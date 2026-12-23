import { Request, Response } from "express";
import { z } from "zod";
import { v2 as cloudinary } from "cloudinary";
import SystemSetting from "../models/systemSetting";
import Advert from "../models/advert";
import { FESTIVE_THEME_IDS, FESTIVE_THEMES, resolveBannerImage } from "../config/festiveThemes";

/**
 * A yyyy-mm-dd day from the form. Ghana is on UTC all year, so the UTC day is
 * the local day. The first day counts from midnight, the last one to its end.
 */
const bannerDay = (edge: "start" | "end") =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a yyyy-mm-dd date")
    .transform((day, ctx) => {
      const date = new Date(`${day}T${edge === "start" ? "00:00:00.000" : "23:59:59.999"}Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Not a real date" });
        return z.NEVER;
      }
      return date;
    });

// For the last three, undefined means "not sent" and null means "cleared".
const advertSchema = z.object({
  title: z.string().max(120).optional(),
  redirectLink: z.string().url().optional().or(z.literal("")),
  order: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
  festiveTheme: z.enum(FESTIVE_THEME_IDS).nullable().optional(),
  startsAt: bannerDay("start").nullable().optional(),
  endsAt: bannerDay("end").nullable().optional(),
});

const endsBeforeStart = (startsAt?: Date | null, endsAt?: Date | null) =>
  Boolean(startsAt && endsAt && endsAt < startsAt);
const WINDOW_ERROR = "The last day cannot be before the first day";

// Helper function to parse FormData body
const parseFormData = (body: any) => {
  return {
    title: body.title || undefined,
    redirectLink: body.redirectLink || undefined,
    order: body.order ? parseInt(body.order, 10) : 0,
    isActive: body.isActive === "true" || body.isActive === true,
    festiveTheme: body.festiveTheme === "" ? null : body.festiveTheme,
    startsAt: body.startsAt === "" ? null : body.startsAt,
    endsAt: body.endsAt === "" ? null : body.endsAt,
  };
};

const uploadImage = async (file: Express.Multer.File) => {
  const image = file;
  const base64Image = image.buffer.toString("base64");
  const dataURI = `data:${image.mimetype};base64,${base64Image}`;

  const uploadResponse = await cloudinary.uploader.upload(dataURI, {
    folder: "adverts",
    invalidate: true,
  });
  return uploadResponse.secure_url;
};

export const getBannerConfig = async (req: Request, res: Response) => {
  try {
    const settings = await SystemSetting.findOne();
    const isBannerEnabled = settings?.isBannerEnabled ?? false;
    const now = new Date();
    // `null` also matches banners saved before the dates existed.
    const adverts = isBannerEnabled
      ? await Advert.find({
          isActive: true,
          $and: [
            { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
            { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
          ],
        }).sort({ order: 1, createdAt: -1 })
      : [];

    return res.json({
      isBannerEnabled,
      adverts: adverts.map((advert) => ({
        ...advert.toObject(),
        ...resolveBannerImage(advert),
      })),
    });
  } catch (error) {
    console.error("getBannerConfig error", error);
    return res.status(500).json({ message: "Failed to load banner config" });
  }
};

/** Public: the built-in festive artwork both promo forms can pick from. */
export const getFestiveThemes = (_req: Request, res: Response) =>
  res.json({ themes: FESTIVE_THEMES });

/** Public: customer-facing delivery / service fees (admin Settings). */
export const getDeliveryConfig = async (_req: Request, res: Response) => {
  try {
    const { resolveServiceFeeConfig } = await import("../services/serviceFees");
    const {
      FEE_MIN_GHS,
      FEE_MAX_GHS,
      resolveCrossAreaFeesGhs,
    } = await import("../utils/deliveryFees");
    const { LAUNCH_AREAS } = await import("../config/launchGeo");
    const fees = await resolveServiceFeeConfig();
    const crossAreaFeesGhs = await resolveCrossAreaFeesGhs();
    return res.json({
      baseDeliveryFeeGhs: fees.shopDeliveryFeeGhs,
      feeMinGhs: FEE_MIN_GHS,
      feeMaxGhs: FEE_MAX_GHS,
      gasDeliveryFeeGhs: fees.gasDeliveryFeeGhs,
      wellnessDeliveryFeeGhs: fees.wellnessDeliveryFeeGhs,
      staticDeliveryFeeGhs: fees.staticDeliveryFeeGhs,
      staticShoppingFeeGhs: fees.staticShoppingFeeGhs,
      momoFeePct: fees.momoFeePct,
      momoFeeFloorGhs: fees.momoFeeFloorGhs,
      momoFeeCapGhs: fees.momoFeeCapGhs,
      gasCylinders: fees.gasCylinders,
      crossAreaFeesGhs,
      areas: LAUNCH_AREAS.map((a) => ({ slug: a.slug, name: a.name })),
    });
  } catch (error) {
    console.error("getDeliveryConfig error", error);
    return res.status(500).json({ message: "Failed to load delivery config" });
  }
};

export const getAdminBannerConfig = async (req: Request, res: Response) => {
  try {
    const settings = await SystemSetting.findOne();
    const isBannerEnabled = settings?.isBannerEnabled ?? false;
    const adverts = await Advert.find().sort({ order: 1, createdAt: -1 });

    return res.json({
      isBannerEnabled,
      adverts: adverts.map((advert) => ({
        ...advert.toObject(),
        ...resolveBannerImage(advert),
        // The edit form needs to know if there is an upload behind the theme.
        uploadedImageUrl: advert.imageUrl || null,
      })),
    });
  } catch (error) {
    console.error("getAdminBannerConfig error", error);
    return res.status(500).json({ message: "Failed to load banner config" });
  }
};

export const toggleBanner = async (req: Request, res: Response) => {
  const parsed = z
    .object({
      enabled: z.boolean(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid payload" });
  }

  try {
    const setting = await SystemSetting.findOneAndUpdate(
      {},
      { isBannerEnabled: parsed.data.enabled },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ isBannerEnabled: setting.isBannerEnabled });
  } catch (error) {
    console.error("toggleBanner error", error);
    return res.status(500).json({ message: "Unable to update banner setting" });
  }
};

export const createAdvert = async (req: Request, res: Response) => {
  try {
    if (!req.file && !req.body.festiveTheme) {
      return res.status(400).json({ message: "Image file is required" });
    }

    // Parse FormData values
    const parsedBody = parseFormData(req.body);
    
    const validated = advertSchema.safeParse(parsedBody);
    if (!validated.success) {
      return res
        .status(400)
        .json({ 
          message: validated.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(", ") 
        });
    }

    if (endsBeforeStart(validated.data.startsAt, validated.data.endsAt)) {
      return res.status(400).json({ message: WINDOW_ERROR });
    }

    const imageUrl = req.file ? await uploadImage(req.file) : undefined;

    const advert = await Advert.create({
      ...validated.data,
      imageUrl,
    });

    return res.status(201).json({ advert });
  } catch (error) {
    console.error("createAdvert error", error);
    return res.status(500).json({ message: "Failed to create advert" });
  }
};

export const updateAdvert = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    const advert = await Advert.findById(id);
    if (!advert) {
      return res.status(404).json({ message: "Advert not found" });
    }

    // Parse FormData values
    const parsedBody = parseFormData(req.body);
    
    const validated = advertSchema.safeParse(parsedBody);
    if (!validated.success) {
      return res
        .status(400)
        .json({ 
          message: validated.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(", ") 
        });
    }

    // Update fields
    advert.title = validated.data.title;
    advert.redirectLink = validated.data.redirectLink;
    advert.order = validated.data.order;
    advert.isActive = validated.data.isActive;
    if (validated.data.startsAt !== undefined) advert.startsAt = validated.data.startsAt;
    if (validated.data.endsAt !== undefined) advert.endsAt = validated.data.endsAt;
    if (endsBeforeStart(advert.startsAt, advert.endsAt)) {
      return res.status(400).json({ message: WINDOW_ERROR });
    }

    // A new upload with no theme sent replaces the artwork, themed or not.
    if (validated.data.festiveTheme !== undefined) advert.festiveTheme = validated.data.festiveTheme;
    else if (req.file) advert.festiveTheme = null;
    if (!advert.festiveTheme && !advert.imageUrl && !req.file) {
      return res.status(400).json({ message: "Image file is required" });
    }

    // Update image if new file is provided
    if (req.file) {
      const imageUrl = await uploadImage(req.file as Express.Multer.File);
      advert.imageUrl = imageUrl;
    }

    await advert.save();
    return res.json({ advert });
  } catch (error) {
    console.error("updateAdvert error", error);
    return res.status(500).json({ message: "Failed to update advert" });
  }
};

export const deleteAdvert = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const advert = await Advert.findByIdAndDelete(id);
    
    if (!advert) {
      return res.status(404).json({ message: "Advert not found" });
    }
    
    return res.json({ message: "Advert deleted" });
  } catch (error) {
    console.error("deleteAdvert error", error);
    return res.status(500).json({ message: "Failed to delete advert" });
  }
};