import { Request, Response } from "express";
import StaticOrder from "../models/staticOrder";
import { sendNewStaticOrderNotifications, sendStatusUpdateNotifications } from "../utils/orderNotifications";
import User from "../models/user";
import { safeCaseInsensitiveRegex } from "../utils/regex";
import { generateTrackingId } from "../utils/tracking";
import { getPagination, buildPagination } from "../utils/pagination";
import {
  canStaticTransition,
  isAssignedTo,
  isStaticOrderStatus,
} from "../utils/jobGuards";
import { FINISHED_JOB_MESSAGE, isLockedToRider } from "../utils/settled";
import { quoteStaticTotals } from "../services/staticQuote";
import { staticFeeToLock } from "../services/weeklyPayouts";
import { logger } from "../utils/logger";
import { PromoError, claimPromoForOrder, computePromoDiscount } from "../services/promos";
import { v2 as cloudinary } from "cloudinary";

const createStaticOrder = async (req: Request, res: Response) => {
  try {
    const {
      staticOrder,
      name,
      phoneNumber,
      location,
      deliveryLocation,
      additionalInfo,
      voiceNoteUrl,
      voiceNotePublicId,
      photoUrls,
      photoPublicIds,
    } = req.body;
    if (!name || !phoneNumber || !deliveryLocation) {
      return res.status(400).json({ message: "Required fields are missing" });
    }

    const isShortHttpsUrl = (u: unknown): u is string =>
      typeof u === "string" && /^https:\/\//i.test(u) && u.length < 2048;

    // Mongo stores URL strings only (never bytes) — see staticOrder model.
    const photos = (Array.isArray(photoUrls) ? photoUrls : [])
      .filter(isShortHttpsUrl)
      .slice(0, 5);
    const photoIds = (Array.isArray(photoPublicIds) ? photoPublicIds : [])
      .filter(
        (p: unknown): p is string =>
          typeof p === "string" && p.length > 0 && p.length < 300
      )
      .slice(0, photos.length);

    const safeVoice = isShortHttpsUrl(voiceNoteUrl) ? voiceNoteUrl : null;
    const safeVoicePublicId =
      safeVoice &&
      typeof voiceNotePublicId === "string" &&
      voiceNotePublicId.length > 0 &&
      voiceNotePublicId.length < 300
        ? voiceNotePublicId
        : null;

    const listText = typeof staticOrder === "string" ? staticOrder.trim() : "";
    if (!listText && !safeVoice && photos.length === 0) {
      return res
        .status(400)
        .json({ message: "Type a list, leave a voice note, or attach a photo" });
    }

    const hasMedia = Boolean(safeVoice || photos.length > 0);
    const promo = await claimPromoForOrder(req.body.promoCode, "static");
    const newStaticOrder = new StaticOrder({
      promoCode: promo?.code ?? null,
      promoDiscountPct: promo?.discountPct ?? 0,
      staticOrder: String(
        listText ||
          (safeVoice
            ? "(Voice note — listen to recording)"
            : "(Photo — see attached pictures)")
      ).slice(0, 2000),
      name,
      phoneNumber,
      location,
      deliveryLocation,
      additionalInfo,
      voiceNoteUrl: safeVoice,
      voiceNotePublicId: safeVoicePublicId,
      photoUrls: photos,
      photoPublicIds: photoIds,
      mediaExpiresAt: hasMedia
        ? new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
        : null,
      status: "pending",
      trackingId: generateTrackingId("REQ"),
      user: (req as any).userId || null,
    });
    await newStaticOrder.save();

    // Auto-assign delivery
    try {
      const locationValue = req.body.deliveryLocation || req.body.location || "";
      const area = locationValue.toString().trim();
      
      let deliveryUser = null;
      
      if (area) {
        // Escape before use in a regex — this input is anonymous and unbounded
        deliveryUser = await User.findOne({
          role: "delivery",
          areaName: safeCaseInsensitiveRegex(area),
        });
      }
      
      if (!deliveryUser) {
        const allDeliveryPersonnel = await User.find({ role: "delivery" });
        if (allDeliveryPersonnel.length > 0) {
          deliveryUser = allDeliveryPersonnel[Math.floor(Math.random() * allDeliveryPersonnel.length)];
        }
      }
      
      if (deliveryUser) {
        newStaticOrder.deliveryPersonnel = deliveryUser._id;
        await newStaticOrder.save();
      }
    } catch (autoErr) {
      console.log("Auto-assign static order failed", autoErr);
    }

    // ✅ Send notifications for new static order
    try {
      await sendNewStaticOrderNotifications(newStaticOrder);
      console.log("✅ Static order notifications sent successfully");
    } catch (e) {
      console.error("❌ Failed to send static order notifications", e);
    }

    res.status(201).json(newStaticOrder.toObject());
  } catch (error: any) {
    if (error instanceof PromoError) return res.status(400).json({ message: error.message });
    console.error("Error posting Static Order to backend:", error);
    if (error.name === "ValidationError") {
      res.status(400).json({ message: "Validation Error", details: error });
    } else {
      res.status(500).json({ message: "Internal Server Error" });
    }
  }
};


const getAllStaticOrders = async (req: Request, res: Response) => {
    try {
        const { page, limit, skip } = getPagination(req);
        const [staticOrders, total] = await Promise.all([
            StaticOrder.find()
                .populate("deliveryPersonnel")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            StaticOrder.countDocuments(),
        ]);

        res.json({ orders: staticOrders, pagination: buildPagination(total, page, limit) });
    } catch (error) {
        console.log(error);
        res.status(500).json({message: "Something went wrong"});
    }
};

const getStaticOrder = async (req: Request, res: Response) => {
    try {
        const staticOrderId = req.params.orderId;
         const staticOrder = await StaticOrder.findById(staticOrderId);

         if(!staticOrder) {
            return res.status(404).json({message: "Static Order not found"});
         }

         return res.json(staticOrder)
    } catch (error) {
        console.log(error);
        res.status(500).json({message: "Something went wrong"});
    }
}

const updateStaticOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status, deliveryPersonnel } = req.body;

    if (!status && !deliveryPersonnel) {
      return res.status(400).json({ message: "No updates provided" });
    }

    if (status && !isStaticOrderStatus(status)) {
      return res.status(400).json({ message: "Invalid static order status" });
    }

    const updatedStaticOrder = await StaticOrder.findById(orderId);
    if (!updatedStaticOrder) {
      return res.status(404).json({ message: "Static Order not found" });
    }
    if (
      deliveryPersonnel &&
      isLockedToRider(updatedStaticOrder) &&
      !isAssignedTo(updatedStaticOrder.deliveryPersonnel, String(deliveryPersonnel))
    ) {
      return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
    }

    const oldStatus = updatedStaticOrder.status || "unknown";
    const lockedFee = await staticFeeToLock(updatedStaticOrder as any, status);

    // Saved through the document so the settled date is recorded.
    if (status) updatedStaticOrder.set("status", status);
    if (deliveryPersonnel) updatedStaticOrder.set("deliveryPersonnel", deliveryPersonnel);
    if (lockedFee != null) updatedStaticOrder.set("quote.deliveryFeeGhs", lockedFee);
    await updatedStaticOrder.save({ validateModifiedOnly: true });
    await updatedStaticOrder.populate("deliveryPersonnel");

    // ✅ Send status update notifications if status changed
    if (status && status !== oldStatus) {
      try {
        await sendStatusUpdateNotifications(updatedStaticOrder, oldStatus, 'static_order');
      } catch (e) {
        console.error("Failed to send static order status update notifications", e);
      }
    }

    res.json(updatedStaticOrder);
  } catch (error) {
    console.log("Error updating Static Order Status", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};



 
// Delivery: list my static orders
export const getMyStaticOrders = async (req: Request, res: Response) => {
  try {
    const orders = await StaticOrder.find({ deliveryPersonnel: (req as any).userId });
    res.json(orders);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "Something went wrong" });
  }
};

// Delivery: update static order (status or self-assign)
export const updateStaticOrderByDelivery = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body as { status?: string };
    const me = (req as any).userId as string;
    const role = (req as any).role as string | undefined;

    let order = await StaticOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: "Static Order not found" });

    if (!order.get("deliveryPersonnel")) {
      const claimed = await StaticOrder.findOneAndUpdate(
        {
          _id: orderId,
          $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
        },
        { $set: { deliveryPersonnel: me } },
        { new: true }
      );
      if (!claimed) {
        return res.status(409).json({ message: "Order already assigned" });
      }
      order = claimed;
    } else if (role !== "superadmin" && !isAssignedTo(order.deliveryPersonnel, me)) {
      return res.status(403).json({ message: "This order is not assigned to you" });
    }
    
    const oldStatus = order.get("status") || "pending";

    if (status) {
      if (!isStaticOrderStatus(status)) {
        return res.status(400).json({ message: "Invalid static order status" });
      }
      if (role !== "superadmin" && !canStaticTransition(oldStatus, status)) {
        return res.status(400).json({
          message: `Cannot move static order from "${oldStatus}" to "${status}"`,
        });
      }
      order.set("status", status);
      const lockedFee = await staticFeeToLock(order as any, status);
      if (lockedFee != null) order.set("quote.deliveryFeeGhs", lockedFee);
    }
    await order.save();

    // ✅ Send status update notifications
    if (status && status !== oldStatus) {
      try {
        await sendStatusUpdateNotifications(order, oldStatus, 'static_order');
      } catch (e) {
        console.error("Failed to send static order status update", e);
      }
    }

    res.json(order);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "Something went wrong" });
  }
};

// Fields safe to hand back on a public tracking lookup. Deliberately excludes
// the customer's name and phone number — the point of tracking is progress, and
// a tracking response is the wrong place to re-disclose personal details.
const PUBLIC_TRACKING_FIELDS =
  "_id staticOrder deliveryLocation additionalInfo status createdAt updatedAt trackingId voiceNoteUrl photoUrls mediaExpiresAt quote promoCode";

// Minimal summary returned for unauthenticated phone-number lookups so a
// caller who only knows a phone number cannot read addresses, shopping lists,
// voice notes, or photos.
const PHONE_LOOKUP_FIELDS =
  "_id trackingId status createdAt updatedAt quote.status quote.totalGhs";

const PHONE_LOOKUP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Build candidate stored formats for a Ghanaian (or international) phone number
 * so "024 123 4567", "+233241234567", and "233241234567" all match cleanly
 * without using a regex over user input.
 */
function phoneCandidates(raw: string): string[] {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return [];

  const set = new Set<string>([trimmed, digits, `+${digits}`]);
  // Ghana local/E.164 normalization (0XXXXXXXXX <-> 233XXXXXXXXX <-> +233XXXXXXXXX)
  if (digits.length === 10 && digits.startsWith("0")) {
    const rest = digits.slice(1);
    set.add(`233${rest}`);
    set.add(`+233${rest}`);
  } else if (digits.length === 12 && digits.startsWith("233")) {
    const rest = digits.slice(3);
    set.add(`0${rest}`);
    set.add(`+${digits}`);
  } else if (digits.length === 9) {
    set.add(`0${digits}`);
    set.add(`233${digits}`);
    set.add(`+233${digits}`);
  }
  return Array.from(set);
}

/**
 * Public: find recent static orders (last 7 days, max 5) by phone number.
 * Returns summary fields only (no address, list, voice note, or photos).
 */
export const trackStaticOrdersByPhone = async (req: Request, res: Response) => {
  try {
    const rawPhone = String(req.query.phone || "").trim();
    const candidates = phoneCandidates(rawPhone);
    if (candidates.length === 0) {
      return res.status(400).json({ message: "Enter a valid phone number" });
    }

    const since = new Date(Date.now() - PHONE_LOOKUP_WINDOW_MS);
    const orders = await StaticOrder.find({
      phoneNumber: { $in: candidates },
      createdAt: { $gte: since },
    })
      .select(PHONE_LOOKUP_FIELDS)
      .sort({ createdAt: -1 })
      .limit(5);

    if (orders.length === 0) {
      return res.status(404).json({
        message: "No recent requests found for that phone number",
      });
    }

    return res.json({ orders });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

/**
 * Public: track one static order by its tracking code.
 *
 * Replaces lookup by phone number, which was enumerable: anyone could iterate
 * Ghanaian mobile numbers and read back names and delivery addresses.
 */
export const trackStaticOrderByCode = async (req: Request, res: Response) => {
  try {
    const trackingId = ((req.query.trackingId as string) || (req.params.trackingId as string) || "").trim();
    if (!trackingId) {
      return res.status(400).json({ message: "A tracking code is required" });
    }

    const order = await StaticOrder.findOne({ trackingId }).select(PUBLIC_TRACKING_FIELDS);
    if (!order) {
      return res.status(404).json({ message: "No order found with that tracking code" });
    }

    return res.json(order);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

/** Signed-in customers can list their own requests without a code. */
export const getMyStaticOrderHistory = async (req: Request, res: Response) => {
  try {
    const orders = await StaticOrder.find({ user: (req as any).userId })
      .select(PUBLIC_TRACKING_FIELDS)
      .sort({ createdAt: -1 })
      .limit(50);
    return res.json(orders);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// Superadmin: re-assign static order to a different delivery personnel
export const reassignStaticOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { deliveryPersonnelId } = req.body;
    const order = await StaticOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: "Static Order not found" });
    if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
    const personnel = await User.findOne({ _id: deliveryPersonnelId, role: "delivery" });
    if (!personnel) return res.status(400).json({ message: "Invalid delivery personnel" });
    order.deliveryPersonnel = personnel._id;
    await order.save();
    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to re-assign static order" });
  }
};
export const quoteStaticOrder = async (req: Request, res: Response) => {
  try {
    const orderId = req.params.orderId || req.params.id;
    const order = await StaticOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: "Static Order not found" });

    const { resolveServiceFeeConfig } = await import("../services/serviceFees");
    const feeDefaults = await resolveServiceFeeConfig();
    const totals = quoteStaticTotals({
      goodsEstimateGhs: Number(req.body.goodsEstimateGhs),
      shoppingFeeGhs: Number(req.body.shoppingFeeGhs ?? feeDefaults.staticShoppingFeeGhs),
      deliveryFeeGhs: Number(req.body.deliveryFeeGhs ?? feeDefaults.staticDeliveryFeeGhs),
    });

    const promoPct = Number(order.get("promoDiscountPct")) || 0;
    if (promoPct > 0) {
      const { discountGhs } = computePromoDiscount(totals.deliveryFeeGhs, promoPct);
      totals.promoDiscountGhs = discountGhs;
      totals.totalGhs = Math.round((totals.totalGhs - discountGhs) * 100) / 100;
    }

    order.set("quote", {
      ...totals,
      quotedBy: (req as any).userId,
      quotedAt: new Date(),
      status: "sent",
    });
    if (req.body.actualGoodsGhs != null) {
      order.set("actualGoodsGhs", Number(req.body.actualGoodsGhs));
    }
    if (typeof req.body.receiptPhotoUrl === "string") {
      order.set("receiptPhotoUrl", req.body.receiptPhotoUrl);
    }
    await order.save();

    logger.info(
      {
        template: "ago_quote_ready",
        trackingId: order.get("trackingId"),
        to: order.get("phoneNumber"),
        totalGhs: totals.totalGhs,
      },
      "static quote ready — enqueueing WhatsApp"
    );

    const { notifyStaticQuoteReady } = await import("../services/whatsappOrderHooks");
    await notifyStaticQuoteReady(order, totals.totalGhs);

    return res.json(order);
  } catch (error: any) {
    const status = error?.status || 500;
    return res.status(status).json({ message: error.message || "Failed to quote" });
  }
};

export const respondStaticQuote = async (req: Request, res: Response) => {
  try {
    const orderId = req.params.orderId || req.params.id;
    const accept = Boolean(req.body.accept);
    const trackingId = String(req.body.trackingId || "").trim();
    const order = await StaticOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: "Static Order not found" });

    const quote = order.get("quote");
    if (!quote || quote.status !== "sent") {
      return res.status(400).json({ message: "No quote waiting for a reply" });
    }

    const userId = (req as any).userId as string | undefined;
    const owns =
      (userId && String(order.get("user") || "") === String(userId)) ||
      (trackingId && trackingId === order.get("trackingId"));
    if (!owns) {
      return res.status(403).json({ message: "Use your tracking code to accept this quote" });
    }

    quote.status = accept ? "accepted" : "declined";
    order.set("quote", quote);
    await order.save();
    return res.json(order);
  } catch (error: any) {
    return res.status(500).json({ message: error.message || "Failed to respond" });
  }
};

export const uploadStaticMedia = async (req: Request, res: Response) => {
  try {
    const file = req.file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ message: "No file uploaded" });

    const isAudio =
      file.mimetype.startsWith("audio/") ||
      file.mimetype === "video/webm" ||
      file.mimetype === "application/octet-stream";
    const isImage = file.mimetype.startsWith("image/");

    if (!isAudio && !isImage) {
      return res.status(400).json({ message: "Only photo or voice files are allowed" });
    }

    // Voice notes: keep Mongo tiny (URL only). Cap raw upload; Cloudinary recompresses.
    if (isAudio && file.size > 1_200_000) {
      return res.status(400).json({
        message: "Voice note too large — keep it under 30 seconds",
      });
    }
    if (isImage && file.size > 8_000_000) {
      return res.status(400).json({
        message: "Photo too large — please use a smaller photo",
      });
    }

    const dataURI = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;

    if (isAudio) {
      const upload = await cloudinary.uploader.upload(dataURI, {
        folder: "static-orders/voice",
        resource_type: "video",
        // Compact speech for free-tier Cloudinary + forever-small Mongo URLs
        format: "mp3",
        transformation: [
          {
            audio_codec: "mp3",
            bit_rate: "32k",
            audio_frequency: 16000,
          },
        ],
      });
      return res.status(201).json({
        url: upload.secure_url,
        bytes: upload.bytes,
        duration: upload.duration,
        publicId: upload.public_id,
        resourceType: upload.resource_type,
      });
    }

    const upload = await cloudinary.uploader.upload(dataURI, {
      folder: "static-orders",
      resource_type: "image",
      // Downscale before storage so Cloudinary (and bandwidth) stay small;
      // Mongo only ever keeps the resulting URL + public id.
      format: "jpg",
      transformation: [{ width: 1280, crop: "limit", quality: "auto:good" }],
    });
    return res.status(201).json({
      url: upload.secure_url,
      bytes: upload.bytes,
      publicId: upload.public_id,
      resourceType: upload.resource_type,
    });
  } catch (error: any) {
    console.error("uploadStaticMedia", error);
    return res.status(500).json({ message: "Upload failed" });
  }
};

export default { createStaticOrder, getAllStaticOrders, getStaticOrder, updateStaticOrder, reassignStaticOrder, quoteStaticOrder, respondStaticQuote, uploadStaticMedia };
