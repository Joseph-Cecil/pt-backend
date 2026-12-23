import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import BinRequest, { BIN_STATUSES } from "../models/binRequest";
import BinCollectorPartner from "../models/binCollectorPartner";
import User from "../models/user";
import { resolveBinFeeGhs, type BinWindow } from "../config/binFees";
import { PromoError, claimPromoForOrder, computePromoDiscount } from "../services/promos";
import { generateTrackingId } from "../utils/tracking";
import { toE164Gh } from "../utils/phone";
import { sendAdminOrderAlert } from "../utils/adminOrderAlert";
import {
  notifyAllBinCollectorsNewRequest,
  notifyBinCollector,
} from "../services/binCollector";

const createSchema = z.object({
  phoneNumber: z.string().min(7).max(20),
  customerName: z.string().max(80).optional(),
  areaName: z.string().min(2).max(80),
  landmark: z.string().min(2).max(200),
  gatePhotoUrl: z.string().url().optional().nullable(),
  loadType: z.enum(["bags", "full_skip"]),
  bagCount: z.coerce.number().int().min(1).max(20).optional(),
  preferredWindow: z
    .enum(["morning", "afternoon", "evening", "missed_us"])
    .optional(),
  missedUs: z.boolean().optional(),
  notes: z.string().max(500).optional(),
  channel: z.enum(["app", "whatsapp", "handler"]).optional(),
});

const BIN_WINDOWS: BinWindow[] = ["morning", "afternoon", "evening"];

/** Older clients sent "missed_us" as a window; split it into window + flag. */
const normalizeWindow = (raw: unknown, missedUs?: boolean) => {
  const w = String(raw || "morning");
  return {
    window: (BIN_WINDOWS as string[]).includes(w) ? (w as BinWindow) : "morning",
    missedUs: Boolean(missedUs) || w === "missed_us",
  };
};

export const quoteBinFee = async (req: Request, res: Response) => {
  const loadType = req.query.loadType === "full_skip" ? "full_skip" : "bags";
  const bagCount = Number(req.query.bagCount) || 1;
  const { window, missedUs } = normalizeWindow(
    req.query.window,
    req.query.missedUs === "true" || req.query.missedUs === "1"
  );
  const feeGhs = await resolveBinFeeGhs({ loadType, bagCount, window, missedUs });
  return res.json({ feeGhs, loadType, bagCount, window, missedUs });
};

export const createBinRequest = async (req: Request, res: Response) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues[0]?.message || "Invalid bin request",
      });
    }
    const data = parsed.data;
    if (data.loadType === "bags" && !data.bagCount) {
      return res.status(400).json({ message: "How many bags?" });
    }

    const { window, missedUs } = normalizeWindow(data.preferredWindow, data.missedUs);
    const baseFeeGhs = await resolveBinFeeGhs({
      loadType: data.loadType,
      bagCount: data.bagCount,
      window,
      missedUs,
    });
    const promo = await claimPromoForOrder(req.body.promoCode, "bin");
    const { finalFee: feeGhs, discountGhs: promoDiscountGhs } = promo
      ? computePromoDiscount(baseFeeGhs, promo.discountPct)
      : { finalFee: baseFeeGhs, discountGhs: 0 };

    const localPhone =
      toE164Gh(data.phoneNumber)?.replace(/^\+233/, "0") || data.phoneNumber;

    const bin = await BinRequest.create({
      user: (req as any).userId || null,
      phoneNumber: localPhone,
      customerName: data.customerName || "",
      areaName: data.areaName.trim(),
      landmark: data.landmark.trim(),
      gatePhotoUrl: data.gatePhotoUrl || null,
      loadType: data.loadType,
      bagCount: data.loadType === "full_skip" ? 1 : data.bagCount || 1,
      preferredWindow: window,
      missedUs,
      notes: data.notes || "",
      feeGhs,
      promoCode: promo?.code ?? null,
      promoDiscountGhs,
      status: "pending",
      statusHistory: [{ status: "pending", changedAt: new Date() }],
      trackingId: generateTrackingId("BIN"),
      channel: data.channel || "app",
    });

    // Leave request open (pending) until a bin collector claims it; notify all collectors.
    await notifyAllBinCollectorsNewRequest(bin);

    const load = data.loadType === "full_skip" ? "Full skip" : `${bin.bagCount} bag(s)`;
    sendAdminOrderAlert({
      kind: "bin",
      reference: bin.trackingId,
      subtitle: load,
      customer: { name: bin.customerName, phone: bin.phoneNumber },
      deliverTo: [bin.areaName, bin.landmark].filter(Boolean).join(" — ") || null,
      warning: missedUs ? "Missed us last time — treat as urgent." : null,
      details: [
        { label: "Load", value: load },
        { label: "Window", value: String(window) },
      ],
      notes: bin.notes,
      totalGhs: Number(bin.feeGhs),
      totalLabel: "Booking fee",
      totalNote: "Gate price is charged on arrival",
      placedAt: bin.createdAt,
    }).catch((e) => console.error("Admin bin alert email failed:", e?.message || e));

    return res.status(201).json(bin);
  } catch (err: any) {
    if (err instanceof PromoError) return res.status(400).json({ message: err.message });
    console.error("createBinRequest", err);
    return res.status(500).json({ message: err.message || "Failed to create bin request" });
  }
};

export const trackBinByCode = async (req: Request, res: Response) => {
  try {
    const trackingId = String(req.params.trackingId || req.query.trackingId || "").trim();
    if (!trackingId) return res.status(400).json({ message: "Tracking code required" });
    const bin = await BinRequest.findOne({ trackingId })
      .populate("collectorUser", "name phoneNumber whatsappNumber")
      .lean();
    if (!bin) return res.status(404).json({ message: "Bin request not found" });
    return res.json(bin);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to track" });
  }
};

export const listMyBinRequests = async (req: Request, res: Response) => {
  try {
    const list = await BinRequest.find({ user: (req as any).userId })
      .sort({ createdAt: -1 })
      .limit(50);
    return res.json({ requests: list });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list" });
  }
};

/** Handler / admin: open bin jobs. */
export const listBinRequests = async (req: Request, res: Response) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const filter: Record<string, unknown> = {};
    if (status && (BIN_STATUSES as readonly string[]).includes(status)) {
      filter.status = status;
    } else {
      filter.status = { $in: ["pending", "assigned", "enroute"] };
    }
    const list = await BinRequest.find(filter)
      .populate("collectorUser", "name phoneNumber isBinCollector isOnline")
      .populate("collectorPartner", "name whatsappNumber")
      .sort({ createdAt: -1 })
      .limit(80);
    return res.json({ requests: list });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list bins" });
  }
};

export const assignBinCollector = async (req: Request, res: Response) => {
  try {
    const { collectorUserId, partnerId } = req.body as {
      collectorUserId?: string;
      partnerId?: string;
    };
    const bin = await BinRequest.findById(req.params.id);
    if (!bin) return res.status(404).json({ message: "Not found" });

    if (collectorUserId) {
      const collector = await User.findOne({
        _id: collectorUserId,
        role: "delivery",
        isBinCollector: true,
      });
      if (!collector) {
        return res.status(400).json({
          message: "Collector must be a delivery user marked isBinCollector",
        });
      }
      bin.collectorUser = collector._id;
      bin.collectorPartner = null;
    } else if (partnerId) {
      const partner = await BinCollectorPartner.findOne({
        _id: partnerId,
        active: true,
      });
      if (!partner) return res.status(400).json({ message: "Invalid partner" });
      bin.collectorPartner = partner._id;
      bin.collectorUser = null;
    } else {
      return res.status(400).json({ message: "Provide collectorUserId or partnerId" });
    }

    if (bin.status === "pending") {
      bin.status = "assigned";
      bin.statusHistory.push({
        status: "assigned",
        changedAt: new Date(),
        note: "Handler assigned",
      });
    }
    await bin.save();
    await notifyBinCollector(bin);
    return res.json(bin);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to assign" });
  }
};

export const updateBinStatus = async (req: Request, res: Response) => {
  try {
    const status = String(req.body.status || "");
    if (!(BIN_STATUSES as readonly string[]).includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const bin = await BinRequest.findById(req.params.id);
    if (!bin) return res.status(404).json({ message: "Not found" });

    const role = (req as any).role as string;
    const userId = (req as any).userId as string;
    if (role === "delivery") {
      const me = await User.findById(userId);
      if (!me?.get("isBinCollector")) {
        return res.status(403).json({ message: "Only trained bin collectors" });
      }
      if (bin.collectorUser && String(bin.collectorUser) !== String(userId)) {
        return res.status(403).json({ message: "Not your bin job" });
      }
    }

    bin.status = status;
    bin.statusHistory.push({
      status,
      changedAt: new Date(),
      note: typeof req.body.note === "string" ? req.body.note : undefined,
    });
    await bin.save();
    return res.json(bin);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to update" });
  }
};

export const listBinPartners = async (_req: Request, res: Response) => {
  try {
    const partners = await BinCollectorPartner.find().sort({ name: 1 });
    return res.json({ partners });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const upsertBinPartner = async (req: Request, res: Response) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(80),
      whatsappNumber: z.string().min(7).max(20),
      areas: z.array(z.string()).optional(),
      active: z.boolean().optional(),
      notes: z.string().max(300).optional(),
      userId: z.string().optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid partner" });
    }
    const e164 = toE164Gh(parsed.data.whatsappNumber);
    if (!e164) {
      return res.status(400).json({ message: "Enter a Ghana WhatsApp number" });
    }

    if (req.params.id) {
      const partner = await BinCollectorPartner.findByIdAndUpdate(
        req.params.id,
        {
          ...parsed.data,
          whatsappNumber: e164,
        },
        { new: true }
      );
      if (!partner) return res.status(404).json({ message: "Not found" });
      return res.json(partner);
    }

    const partner = await BinCollectorPartner.create({
      ...parsed.data,
      whatsappNumber: e164,
      areas: parsed.data.areas || [],
      active: parsed.data.active !== false,
    });
    return res.status(201).json(partner);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to save partner" });
  }
};

/** What this collector owes Ago each week (platform fee on collected bins). */
export const listCollectorBinFees = async (req: Request, res: Response) => {
  try {
    const me = await User.findById((req as any).userId);
    if (!me?.get("isBinCollector")) {
      return res.status(403).json({ message: "Not a bin collector" });
    }
    const { listCollectorBinFees: list } = await import("../services/platformLedgers");
    return res.json(await list(me._id as any));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

/** Open (unclaimed) bin requests for bin collectors to claim. */
export const listAvailableBinRequests = async (req: Request, res: Response) => {
  try {
    const role = (req as any).role as string;
    const me = await User.findById((req as any).userId);
    if (role !== "superadmin" && !me?.get("isBinCollector")) {
      return res.status(403).json({ message: "Not a bin collector" });
    }
    const requests = await BinRequest.find({
      status: "pending",
      collectorUser: null,
      collectorPartner: null,
    })
      .sort({ createdAt: -1 })
      .limit(50);
    return res.json({ requests });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to load open bin requests" });
  }
};

/** Atomic claim of an open bin request by a bin collector. */
export const claimBinRequest = async (req: Request, res: Response) => {
  try {
    const me = await User.findById((req as any).userId);
    if (!me?.get("isBinCollector")) {
      return res.status(403).json({ message: "Only bin collectors can claim bin jobs" });
    }
    const claimed = await BinRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        status: "pending",
        collectorUser: null,
        collectorPartner: null,
      },
      {
        $set: { collectorUser: me._id, status: "assigned" },
        $push: {
          statusHistory: {
            status: "assigned",
            changedAt: new Date(),
            note: "Claimed by bin collector",
          },
        },
      },
      { new: true }
    );
    if (!claimed) {
      return res.status(409).json({ message: "Bin request already claimed or no longer open" });
    }
    return res.json(claimed);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to claim bin request" });
  }
};

/** Admin: list all bin collectors (and delivery riders eligible to be promoted). */
export const listBinCollectors = async (_req: Request, res: Response) => {
  try {
    const [collectors, riders] = await Promise.all([
      User.find({ role: "delivery", isBinCollector: true })
        .select("_id name email phoneNumber areaName isOnline isBinCollector createdAt")
        .sort({ createdAt: -1 })
        .lean(),
      User.find({ role: "delivery", isBinCollector: { $ne: true } })
        .select("_id name email phoneNumber areaName isOnline")
        .sort({ name: 1 })
        .lean(),
    ]);
    return res.json({ collectors, riders });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list bin collectors" });
  }
};

const createCollectorSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  phoneNumber: z.string().min(7).max(20),
  areaName: z.string().min(2).max(80),
  password: z.string().min(6).max(100),
});

/** Admin: create a new bin collector account (role: delivery, isBinCollector: true). */
export const createBinCollector = async (req: Request, res: Response) => {
  try {
    const parsed = createCollectorSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues[0]?.message || "Invalid collector details",
      });
    }
    const { name, email, phoneNumber, areaName, password } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(400).json({ message: "User with this email already exists" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const collector = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      phoneNumber: phoneNumber.trim(),
      whatsappNumber: toE164Gh(phoneNumber) || phoneNumber.trim(),
      areaName: areaName.trim(),
      passwordHash,
      role: "delivery",
      isBinCollector: true,
      onboardingStatus: "active",
      isOnline: true,
    });
    return res.status(201).json({
      message: "Bin collector created",
      collector: {
        _id: collector._id,
        name: collector.name,
        email: collector.email,
        phoneNumber: collector.phoneNumber,
        areaName: collector.areaName,
        isBinCollector: true,
        isOnline: collector.isOnline,
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to create bin collector" });
  }
};

/** Admin: toggle isBinCollector on an existing delivery user. */
export const toggleBinCollectorFlag = async (req: Request, res: Response) => {
  try {
    const user = await User.findOne({ _id: req.params.userId, role: "delivery" });
    if (!user) return res.status(404).json({ message: "Delivery user not found" });
    const next =
      typeof req.body?.isBinCollector === "boolean"
        ? req.body.isBinCollector
        : !user.get("isBinCollector");
    user.set("isBinCollector", next);
    await user.save();
    return res.json({
      _id: user._id,
      name: user.name,
      isBinCollector: next,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to update bin collector" });
  }
};

/** Collector inbox — trained riders only. */
export const listCollectorBinJobs = async (req: Request, res: Response) => {
  try {
    const me = await User.findById((req as any).userId);
    if (!me?.get("isBinCollector")) {
      return res.status(403).json({ message: "Not a bin collector" });
    }
    const jobs = await BinRequest.find({
      collectorUser: me._id,
      status: { $in: ["assigned", "enroute"] },
    }).sort({ updatedAt: -1 });
    return res.json({ requests: jobs });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};
