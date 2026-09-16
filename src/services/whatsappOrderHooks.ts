import User from "../models/user";
import UserSettings from "../models/UserSettings";
import { toE164Gh, phoneLookupVariants } from "../utils/phone";
import { enqueueWhatsApp } from "./whatsappOutbound";
import {
  shopStatusPreview,
  templateForShopStatus,
  wellnessSafePreview,
} from "./whatsappPreview";
import { logger } from "../utils/logger";

const resolveCustomerE164 = async (order: any): Promise<string | null> => {
  if (order?.user) {
    const user =
      typeof order.user === "object" && order.user.whatsappNumber
        ? order.user
        : await User.findById(order.user).select("whatsappNumber phoneNumber");
    if (user) {
      const raw = user.whatsappNumber || user.phoneNumber;
      if (raw) {
        const e164 = toE164Gh(String(raw));
        if (e164) return e164;
      }
    }
  }
  const phone = order?.phoneNumber || order?.deliveryDetails?.phone;
  if (phone) return toE164Gh(String(phone));
  return null;
};

const wantsWhatsAppUpdates = async (userId: unknown): Promise<boolean> => {
  if (!userId) return true;
  const settings = await UserSettings.findOne({ user: userId }).lean();
  if (!settings) return true;
  return (settings as any).channels?.whatsappOrderUpdates !== false;
};

export const notifyOrderWhatsAppStatus = async (order: any, status: string) => {
  try {
    const template = templateForShopStatus(status);
    if (!template) return;

    const e164 = await resolveCustomerE164(order);
    if (!e164) return;
    if (!(await wantsWhatsAppUpdates(order.user?._id || order.user))) return;

    const code = String(order._id).slice(-6).toUpperCase();
    const preview =
      order?.orderKind === "wellness" || order?.type === "wellness"
        ? wellnessSafePreview({ trackingId: order.trackingId || code })
        : shopStatusPreview(status, code);

    await enqueueWhatsApp({
      toE164: e164,
      templateName: template,
      bodyParams: [code],
      previewText: preview,
      relatedOrderId: String(order._id),
      relatedKind: "shop",
    });

    if (!order.get?.("whatsappThreadId") && order.set) {
      order.set("whatsappThreadId", e164);
      await order.save().catch(() => undefined);
    }
  } catch (err) {
    logger.error({ err }, "notifyOrderWhatsAppStatus failed");
  }
};

export const notifyMomoAssignedWhatsApp = async (momo: any) => {
  try {
    const e164 = await resolveCustomerE164(momo);
    if (!e164) return;
    if (!(await wantsWhatsAppUpdates(momo.user))) return;
    const code = momo.trackingId || String(momo._id).slice(-6);
    await enqueueWhatsApp({
      toE164: e164,
      templateName: "ago_momo_agent_assigned",
      bodyParams: [String(code)],
      previewText: `MoMo agent assigned for ${code}`,
      relatedOrderId: String(momo._id),
      relatedKind: "momo",
    });
  } catch (err) {
    logger.error({ err }, "notifyMomoAssignedWhatsApp failed");
  }
};

export const notifyStaticQuoteReady = async (order: any, totalGhs: number) => {
  try {
    const raw = order.phoneNumber;
    let e164 = raw ? toE164Gh(String(raw)) : null;
    if (!e164 && order.user) {
      e164 = await resolveCustomerE164(order);
    }
    if (!e164) return;

    const trackingId = order.trackingId || String(order._id).slice(-6);
    await enqueueWhatsApp({
      toE164: e164,
      templateName: "ago_quote_ready",
      bodyParams: [String(trackingId), `₵${Number(totalGhs).toFixed(2)}`],
      previewText: `Quote ready for ${trackingId}: ₵${Number(totalGhs).toFixed(2)}. Reply 1 confirm, 2 change.`,
      relatedOrderId: String(order._id),
      relatedKind: "static",
    });

    const WhatsAppConversation = (await import("../models/whatsappConversation")).default;
    const variants = phoneLookupVariants(e164);
    await WhatsAppConversation.findOneAndUpdate(
      { phoneE164: { $in: variants.concat(e164) } },
      {
        phoneE164: e164,
        state: "quote_sent",
        pendingStaticOrderId: order._id,
      },
      { upsert: true }
    );
  } catch (err) {
    logger.error({ err }, "notifyStaticQuoteReady failed");
  }
};

export const notifyAdLiveWhatsApp = async (campaign: any, recipients: string[]) => {
  let queued = 0;
  for (const to of recipients) {
    const e164 = toE164Gh(to);
    if (!e164) continue;
    await enqueueWhatsApp({
      toE164: e164,
      templateName: "ago_ad_live",
      bodyParams: [String(campaign.title || campaign.headline || "Ago offer")],
      previewText: `New Ago offer: ${campaign.title || "vendor special"}`,
      relatedKind: "ad",
    });
    queued += 1;
  }
  return queued;
};

export const notifyServiceStatusWhatsApp = async (
  order: any,
  kind: "gas" | "wellness",
  status: string
) => {
  try {
    const template = templateForShopStatus(status);
    if (!template) return;
    const e164 = await resolveCustomerE164(order);
    if (!e164) return;
    const code = order.trackingId || String(order._id).slice(-6);
    const preview =
      kind === "wellness"
        ? wellnessSafePreview({ trackingId: code })
        : kind === "gas" && status === "delivered"
          ? `Gas ${code} delivered. Ask the rider for the plant receipt.`
          : kind === "gas"
            ? `Gas ${code} is now ${status}.`
            : shopStatusPreview(status, code);
    await enqueueWhatsApp({
      toE164: e164,
      templateName: template,
      bodyParams: [String(code)],
      previewText: preview,
      relatedOrderId: String(order._id),
      relatedKind: kind,
    });
  } catch (err) {
    logger.error({ err }, "notifyServiceStatusWhatsApp failed");
  }
};
