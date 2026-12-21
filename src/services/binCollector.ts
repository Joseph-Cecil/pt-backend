import User from "../models/user";
import BinCollectorPartner from "../models/binCollectorPartner";
import { toE164Gh } from "../utils/phone";
import { enqueueWhatsAppText } from "./whatsappOutbound";
import { notifyUser } from "../utils/push";
import { logger } from "../utils/logger";

/**
 * Prefer an online delivery user flagged as bin-trained in the area.
 * Never fall back to a random food rider.
 */
export const pickTrainedBinCollector = async (areaName?: string) => {
  const filter: Record<string, unknown> = {
    role: "delivery",
    isBinCollector: true,
    onboardingStatus: { $in: ["approved", "active", ""] },
  };
  if (areaName) {
    const area = String(areaName).trim();
    const byArea = await User.findOne({
      ...filter,
      isOnline: true,
      $or: [
        { areaName: new RegExp(`^${escapeRe(area)}$`, "i") },
        { zone: new RegExp(escapeRe(area), "i") },
      ],
    });
    if (byArea) return byArea;
  }
  return User.findOne({ ...filter, isOnline: true });
};

export const findPartnerForArea = async (areaName: string) => {
  const area = String(areaName).trim();
  const partners = await BinCollectorPartner.find({ active: true });
  const match = partners.find((p) =>
    (p.areas || []).some((a: string) => a.toLowerCase() === area.toLowerCase())
  );
  if (match) return match;
  return partners.find((p) => !(p.areas || []).length) || null;
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** WhatsApp the assigned collector (app user or partner number). */
export const notifyBinCollector = async (bin: any) => {
  try {
    let to: string | null = null;
    if (bin.collectorUser) {
      const user =
        typeof bin.collectorUser === "object" && bin.collectorUser.whatsappNumber
          ? bin.collectorUser
          : await User.findById(bin.collectorUser).select(
              "whatsappNumber phoneNumber name"
            );
      const raw = user?.whatsappNumber || user?.phoneNumber;
      to = raw ? toE164Gh(String(raw)) : null;
    }
    if (!to && bin.collectorPartner) {
      const partner =
        typeof bin.collectorPartner === "object" && bin.collectorPartner.whatsappNumber
          ? bin.collectorPartner
          : await BinCollectorPartner.findById(bin.collectorPartner);
      to = partner?.whatsappNumber ? toE164Gh(String(partner.whatsappNumber)) : null;
    }
    if (!to) {
      // Last resort: partner for the area (may create notify without assignment)
      const partner = await findPartnerForArea(bin.areaName);
      if (partner?.whatsappNumber) {
        to = toE164Gh(String(partner.whatsappNumber));
        if (!bin.collectorPartner) {
          bin.collectorPartner = partner._id;
        }
      }
    }
    if (!to) {
      logger.info({ trackingId: bin.trackingId }, "Bin: no collector WhatsApp to notify");
      return false;
    }

    const load =
      bin.loadType === "full_skip"
        ? "full skip"
        : `${bin.bagCount || 1} bag(s)`;
    const text =
      `Ago bin job ${bin.trackingId}\n` +
      `${bin.areaName} · ${bin.landmark}\n` +
      `${load} · window ${bin.preferredWindow}${bin.missedUs ? " · truck missed them" : ""}\n` +
      `Booking fee ₵${Number(bin.feeGhs).toFixed(2)} · add your gate price on arrival · call ${bin.phoneNumber}\n` +
      (bin.notes ? `Note: ${String(bin.notes).slice(0, 120)}\n` : "") +
      `Reply when collected.`;

    await enqueueWhatsAppText({
      toE164: to,
      text,
      relatedOrderId: String(bin._id),
      relatedKind: "other",
    });
    bin.collectorNotifiedAt = new Date();
    await bin.save();
    return true;
  } catch (err) {
    logger.error({ err }, "notifyBinCollector failed");
    return false;
  }
};

/**
 * Broadcast a new open bin request to all bin collectors (in-app + FCM push + WhatsApp).
 * Request stays pending until a collector claims it.
 */
export const notifyAllBinCollectorsNewRequest = async (bin: any) => {
  try {
    const collectors = await User.find({
      role: "delivery",
      isBinCollector: true,
    }).select("_id name fcmToken whatsappNumber phoneNumber areaName");

    const load =
      bin.loadType === "full_skip"
        ? "full skip"
        : `${bin.bagCount || 1} bag(s)`;
    const fee = Number(bin.feeGhs || 0).toFixed(2);
    const title = `New bin pickup · ${bin.areaName}`;
    const urgent = bin.missedUs ? " · truck missed them" : "";
    const body = `${bin.landmark} (${load}${urgent}) — booking ₵${fee} + your gate price. Open app to claim.`;

    await Promise.allSettled(
      collectors.map(async (c: any) => {
        await notifyUser(c, {
          title,
          body,
          orderId: String(bin._id),
          type: "new_order",
          data: { kind: "bin", binId: String(bin._id), trackingId: bin.trackingId || "" },
        });
        const raw = c.whatsappNumber || c.phoneNumber;
        const to = raw ? toE164Gh(String(raw)) : null;
        if (to) {
          await enqueueWhatsAppText({
            toE164: to,
            text:
              `New Ago bin request ${bin.trackingId}\n` +
              `${bin.areaName} · ${bin.landmark}\n` +
              `${load}${urgent} · booking ₵${fee} + your gate price\n` +
              `Open the app to claim this pickup.`,
            relatedOrderId: String(bin._id),
            relatedKind: "other",
          });
        }
      })
    );

    if (collectors.length > 0) {
      bin.collectorNotifiedAt = new Date();
      await bin.save();
    }
    return collectors.length;
  } catch (err) {
    logger.error({ err }, "notifyAllBinCollectorsNewRequest failed");
    return 0;
  }
};
