import Order from "../models/order";
import Restaurant from "../models/restaurant";
import StaticOrder from "../models/staticOrder";
import User from "../models/user";
import WhatsAppConversation from "../models/whatsappConversation";
import { generateTrackingId } from "../utils/tracking";
import { toE164Gh, phoneLookupVariants } from "../utils/phone";
import { enqueueWhatsApp, enqueueWhatsAppText } from "./whatsappOutbound";
import { logger } from "../utils/logger";

const digitsToE164 = (fromDigits: string): string | null => {
  const raw = fromDigits.startsWith("+") ? fromDigits : `+${fromDigits}`;
  return toE164Gh(raw) || toE164Gh(`0${fromDigits.replace(/^233/, "")}`);
};

const findUserByPhone = async (e164: string) => {
  const variants = phoneLookupVariants(e164);
  return User.findOne({
    $or: [{ whatsappNumber: { $in: variants } }, { phoneNumber: { $in: variants } }],
  });
};

const orderCodeSuffix = (code: string) => {
  const cleaned = code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  // AGO4821 / 4821 / last 4–6 of ObjectId hex
  const m = cleaned.match(/(?:AGO)?([A-F0-9]{4,8})$/i);
  return (m?.[1] || cleaned).slice(-6);
};

/**
 * Vendor: "A AGO4821" / "R 4821" — must match whatsappNumber + restaurant ownership + order code.
 */
const handleVendorAR = async (e164: string, letter: "A" | "R", codeRaw: string) => {
  const user = await findUserByPhone(e164);
  if (!user || user.role !== "shop_owner") {
    await enqueueWhatsAppText({
      toE164: e164,
      text: "We no fit match this number to a shop. Sign in on the app and link WhatsApp first.",
      relatedKind: "other",
    });
    return;
  }

  const restaurant = await Restaurant.findOne({ user: user._id });
  if (!restaurant) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: "No shop linked to this WhatsApp yet.",
      relatedKind: "other",
    });
    return;
  }

  const suffix = orderCodeSuffix(codeRaw);
  const candidates = await Order.find({
    restaurant: restaurant._id,
    status: { $in: ["pending", "placed"] },
  })
    .sort({ createdAt: -1 })
    .limit(40);

  const order = candidates.find((o) =>
    String(o._id).toUpperCase().endsWith(suffix.toUpperCase())
  );

  if (!order) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: `No open order ending ${suffix} for your shop. Check the code and try again.`,
      relatedKind: "other",
    });
    return;
  }

  if (letter === "A") {
    order.status = "received" as any;
    order.set("channel", order.get("channel") || "whatsapp");
    await order.save();
    await enqueueWhatsAppText({
      toE164: e164,
      text: `Accepted order …${suffix}. Customer go get a status message.`,
      relatedOrderId: String(order._id),
      relatedKind: "shop",
    });
    // Customer status template is fired from notification helper when status updates elsewhere;
    // fire here too so WhatsApp-only accepts still notify.
    const { notifyOrderWhatsAppStatus } = await import("./whatsappOrderHooks");
    await notifyOrderWhatsAppStatus(order, "received");
  } else {
    order.set("rejection", {
      rejectedAt: new Date(),
      reason: "Rejected via WhatsApp",
      rejectedBy: user._id,
    });
    order.status = "cancelled" as any;
    await order.save();
    await enqueueWhatsAppText({
      toE164: e164,
      text: `Rejected order …${suffix}.`,
      relatedOrderId: String(order._id),
      relatedKind: "shop",
    });
  }
};

const handleQuoteReply = async (e164: string, accept: boolean) => {
  const conv = await WhatsAppConversation.findOne({ phoneE164: e164 });
  if (!conv?.pendingStaticOrderId || !["quote_sent", "awaiting_quote"].includes(conv.state)) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: "No quote waiting. Send your list and we go price am.",
      relatedKind: "static",
    });
    return;
  }

  const order = await StaticOrder.findById(conv.pendingStaticOrderId);
  if (!order) {
    conv.state = "idle";
    conv.pendingStaticOrderId = null;
    await conv.save();
    await enqueueWhatsAppText({
      toE164: e164,
      text: "That request expire. Send your list again.",
      relatedKind: "static",
    });
    return;
  }

  const quote = order.get("quote");
  if (!quote || quote.status !== "sent") {
    await enqueueWhatsAppText({
      toE164: e164,
      text: "Quote not ready yet. We go message you when e set.",
      relatedKind: "static",
      relatedOrderId: String(order._id),
    });
    return;
  }

  if (accept) {
    quote.status = "accepted";
    order.set("quote", quote);
    order.set("status", "pending");
    await order.save();
    conv.state = "idle";
    await conv.save();
    await enqueueWhatsAppText({
      toE164: e164,
      text: `Amee! Request ${order.get("trackingId")} confirmed. Rider go buy am.`,
      relatedKind: "static",
      relatedOrderId: String(order._id),
    });
  } else {
    quote.status = "declined";
    order.set("quote", quote);
    await order.save();
    conv.state = "awaiting_change";
    await conv.save();
    await enqueueWhatsAppText({
      toE164: e164,
      text: "Ok — send the change (items or address) and we go re-quote.",
      relatedKind: "static",
      relatedOrderId: String(order._id),
    });
  }
};

const handleFreeText = async (e164: string, text: string, threadId: string | null) => {
  const user = await findUserByPhone(e164);
  let conv = await WhatsAppConversation.findOne({ phoneE164: e164 });
  if (!conv) {
    conv = await WhatsAppConversation.create({
      phoneE164: e164,
      state: "idle",
      threadId,
    });
  }

  if (conv.state === "awaiting_change" && conv.pendingStaticOrderId) {
    const existing = await StaticOrder.findById(conv.pendingStaticOrderId);
    if (existing) {
      existing.set(
        "staticOrder",
        `${existing.get("staticOrder")}\n[change] ${text}`.slice(0, 2000)
      );
      existing.set("quote", undefined);
      await existing.save();
      conv.state = "awaiting_quote";
      conv.lastInboundText = text;
      await conv.save();
      await enqueueWhatsAppText({
        toE164: e164,
        text: `Got the change for ${existing.get("trackingId")}. We go send a new quote.`,
        relatedKind: "static",
        relatedOrderId: String(existing._id),
      });
      return;
    }
  }

  const local = e164.replace(/^\+233/, "0");
  const order = await StaticOrder.create({
    staticOrder: text.slice(0, 2000),
    name: user?.name || "WhatsApp customer",
    phoneNumber: local || e164,
    deliveryLocation: user?.areaName || "WhatsApp — confirm area",
    additionalInfo: "Channel: WhatsApp",
    status: "pending",
    trackingId: generateTrackingId("REQ"),
    user: user?._id || null,
  });

  conv.state = "awaiting_quote";
  conv.pendingStaticOrderId = order._id;
  conv.lastInboundText = text;
  conv.threadId = threadId || conv.threadId;
  await conv.save();

  await enqueueWhatsAppText({
    toE164: e164,
    text: `Amee! We get your list (${order.get("trackingId")}). Handler go send a quote — reply 1 to confirm, 2 to change when you see the price.`,
    relatedKind: "static",
    relatedOrderId: String(order._id),
  });
};

export const processInboundWhatsApp = async (opts: {
  fromDigits: string;
  text: string;
  messageId: string;
  threadId?: string | null;
}) => {
  const e164 = digitsToE164(opts.fromDigits);
  if (!e164) {
    logger.warn({ from: opts.fromDigits }, "WhatsApp inbound: bad phone");
    return;
  }

  const text = opts.text.trim();
  const ar = text.match(/^\s*([AaRr])\s+([A-Za-z0-9-]{3,20})\s*$/);
  if (ar) {
    await handleVendorAR(e164, ar[1].toUpperCase() as "A" | "R", ar[2]);
    return;
  }

  if (/^\s*1\s*$/.test(text)) {
    await handleQuoteReply(e164, true);
    return;
  }
  if (/^\s*2\s*$/.test(text)) {
    await handleQuoteReply(e164, false);
    return;
  }

  await handleFreeText(e164, text, opts.threadId || null);
};
