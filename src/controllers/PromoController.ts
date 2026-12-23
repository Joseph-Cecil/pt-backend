import { Request, Response } from "express";
import { v2 as cloudinary } from "cloudinary";
import Promo, { PROMO_BANNER_MODES, PROMO_SERVICES } from "../models/promo";
import {
  PromoError,
  findBannerPromo,
  findUsablePromo,
  isPromoService,
  normalizePromoCode,
} from "../services/promos";

const CODE_RE = /^[A-Z0-9_-]{3,24}$/;

const parseDate = (v: unknown): Date | null | undefined => {
  if (v === null || v === "") return null;
  if (v === undefined) return undefined;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
};

/** Whitelist + validate admin input. Returns an error message or the clean patch. */
const buildPatch = (body: any, creating: boolean): { error?: string; patch?: Record<string, unknown> } => {
  const patch: Record<string, unknown> = {};

  if (body.name !== undefined || creating) {
    const name = String(body.name ?? "").trim();
    if (!name || name.length > 80) return { error: "Promo name is required (max 80 characters)" };
    patch.name = name;
  }
  if (body.code !== undefined || creating) {
    const code = normalizePromoCode(body.code);
    if (!CODE_RE.test(code)) {
      return { error: "Code must be 3–24 letters, numbers, - or _" };
    }
    patch.code = code;
  }
  if (body.discountPct !== undefined || creating) {
    const pct = Number(body.discountPct);
    if (!Number.isFinite(pct) || pct < 1 || pct > 100) {
      return { error: "Discount must be between 1% and 100%" };
    }
    patch.discountPct = Math.round(pct * 100) / 100;
  }
  if (body.appliesTo !== undefined) {
    const list = Array.isArray(body.appliesTo) ? body.appliesTo.filter(isPromoService) : [];
    if (list.length === 0) return { error: "Pick at least one service for the promo" };
    patch.appliesTo = Array.from(new Set(list));
  }
  if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);
  if (body.showBanner !== undefined) patch.showBanner = Boolean(body.showBanner);

  const startsAt = parseDate(body.startsAt);
  const endsAt = parseDate(body.endsAt);
  if (startsAt !== undefined) patch.startsAt = startsAt;
  if (endsAt !== undefined) patch.endsAt = endsAt;
  if (startsAt instanceof Date && endsAt instanceof Date && endsAt <= startsAt) {
    return { error: "End date must be after the start date" };
  }

  if (body.maxUses !== undefined) {
    if (body.maxUses === null || body.maxUses === "") patch.maxUses = null;
    else {
      const n = Number(body.maxUses);
      if (!Number.isInteger(n) || n < 1) return { error: "Max uses must be a whole number above 0" };
      patch.maxUses = n;
    }
  }

  if (body.bannerMode !== undefined) {
    if (!(PROMO_BANNER_MODES as readonly string[]).includes(body.bannerMode)) {
      return { error: "Banner mode must be template or image" };
    }
    patch.bannerMode = body.bannerMode;
  }
  if (body.bannerHeadline !== undefined) {
    patch.bannerHeadline = String(body.bannerHeadline ?? "").trim().slice(0, 80);
  }
  if (body.bannerMessage !== undefined) {
    patch.bannerMessage = String(body.bannerMessage ?? "").trim().slice(0, 240);
  }
  return { patch };
};

const duplicateCode = (err: any) => err?.code === 11000;

/* ---------------- Public ---------------- */

/** GET /api/promos/validate?code=AGO50&service=shop */
export const validatePromo = async (req: Request, res: Response) => {
  try {
    const service = String(req.query.service || "");
    if (!isPromoService(service)) {
      return res.status(400).json({ message: `Service must be one of: ${PROMO_SERVICES.join(", ")}` });
    }
    const promo = await findUsablePromo(req.query.code, service);
    return res.json({
      valid: true,
      code: promo.code,
      name: promo.name,
      discountPct: promo.discountPct,
    });
  } catch (err) {
    if (err instanceof PromoError) return res.status(400).json({ valid: false, message: err.message });
    console.error(err);
    return res.status(500).json({ message: "Could not check that promo code" });
  }
};

/** GET /api/promos/banner — the live promo featured on the homepage popup. */
export const getBannerPromo = async (_req: Request, res: Response) => {
  try {
    const promo = await findBannerPromo();
    return res.json({ promo: promo || null });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not load promo" });
  }
};

/* ---------------- Superadmin ---------------- */

export const listPromos = async (_req: Request, res: Response) => {
  try {
    const promos = await Promo.find().sort({ createdAt: -1 }).limit(200).lean();
    return res.json({ promos });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not load promos" });
  }
};

export const createPromo = async (req: Request, res: Response) => {
  try {
    const { error, patch } = buildPatch(req.body, true);
    if (error) return res.status(400).json({ message: error });
    const promo = await Promo.create({ ...patch, createdBy: (req as any).userId || null });
    return res.status(201).json({ promo });
  } catch (err) {
    if (duplicateCode(err)) return res.status(409).json({ message: "A promo with that code already exists" });
    console.error(err);
    return res.status(500).json({ message: "Could not create promo" });
  }
};

export const updatePromo = async (req: Request, res: Response) => {
  try {
    const { error, patch } = buildPatch(req.body, false);
    if (error) return res.status(400).json({ message: error });
    const promo = await Promo.findByIdAndUpdate(req.params.promoId, { $set: patch }, { new: true });
    if (!promo) return res.status(404).json({ message: "Promo not found" });
    return res.json({ promo });
  } catch (err) {
    if (duplicateCode(err)) return res.status(409).json({ message: "A promo with that code already exists" });
    console.error(err);
    return res.status(500).json({ message: "Could not update promo" });
  }
};

export const deletePromo = async (req: Request, res: Response) => {
  try {
    const promo = await Promo.findByIdAndDelete(req.params.promoId);
    if (!promo) return res.status(404).json({ message: "Promo not found" });
    const publicId = promo.get("bannerImagePublicId");
    if (publicId) cloudinary.uploader.destroy(publicId).catch(() => undefined);
    return res.json({ message: "Promo deleted" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not delete promo" });
  }
};

/** POST /api/admin-order/promos/:promoId/banner-image (multipart "image"). */
export const uploadPromoBannerImage = async (req: Request, res: Response) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "Choose an image to upload" });
    const promo = await Promo.findById(req.params.promoId);
    if (!promo) return res.status(404).json({ message: "Promo not found" });

    const dataURI = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
    const uploaded = await cloudinary.uploader.upload(dataURI, {
      folder: "promo-banners",
      transformation: [{ width: 1200, crop: "limit", quality: "auto:good", fetch_format: "auto" }],
    });

    const oldPublicId = promo.get("bannerImagePublicId");
    promo.set("bannerImageUrl", uploaded.secure_url);
    promo.set("bannerImagePublicId", uploaded.public_id);
    promo.set("bannerMode", "image");
    await promo.save();
    if (oldPublicId) cloudinary.uploader.destroy(oldPublicId).catch(() => undefined);

    return res.json({ promo });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not upload banner image" });
  }
};
