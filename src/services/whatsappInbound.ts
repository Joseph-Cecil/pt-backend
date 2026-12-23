import Order from "../models/order";
import Restaurant from "../models/restaurant";
import StaticOrder from "../models/staticOrder";
import User from "../models/user";
import WhatsAppConversation from "../models/whatsappConversation";
import { generateTrackingId } from "../utils/tracking";
import { toE164Gh, phoneLookupVariants } from "../utils/phone";
import { findUserByWhatsAppSender } from "./accountLookup";
import { enqueueWhatsAppText } from "./whatsappOutbound";
import { applyRestaurantOrderStatus } from "./whatsappOrderActions";
import { logger } from "../utils/logger";
import { sendAdminOrderAlert } from "../utils/adminOrderAlert";

const digitsToE164 = (fromDigits: string): string | null => {
  const raw = fromDigits.startsWith("+") ? fromDigits : `+${fromDigits}`;
  return toE164Gh(raw) || toE164Gh(`0${fromDigits.replace(/^233/, "")}`);
};

const findUserByPhone = findUserByWhatsAppSender;

const orderCodeSuffix = (code: string) => {
  const cleaned = code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const m = cleaned.match(/(?:AGO)?([A-F0-9]{4,8})$/i);
  return (m?.[1] || cleaned).slice(-6);
};

const findShopOrder = async (restaurantId: unknown, suffix: string) => {
  const candidates = await Order.find({
    restaurant: restaurantId,
    status: {
      $in: [
        "pending",
        "placed",
        "received",
        "preparing",
        "readyForPickup",
        "seen",
        "inProgress",
        "outForDelivery",
        "paid",
      ],
    },
  })
    .sort({ createdAt: -1 })
    .limit(50);

  return candidates.find((o) =>
    String(o._id).toUpperCase().endsWith(suffix.toUpperCase())
  );
};

const findRiderOrder = async (riderId: unknown, suffix: string) => {
  const candidates = await Order.find({
    deliveryPersonnel: riderId,
    status: {
      $in: [
        "pending",
        "placed",
        "received",
        "preparing",
        "readyForPickup",
        "seen",
        "inProgress",
        "outForDelivery",
        "paid",
      ],
    },
  })
    .sort({ createdAt: -1 })
    .limit(50);

  return candidates.find((o) =>
    String(o._id).toUpperCase().endsWith(suffix.toUpperCase())
  );
};

const vendorStatusMap: Record<string, string> = {
  A: "received",
  R: "rejected",
  C: "preparing",
  K: "readyForPickup",
};

const riderStatusMap: Record<string, string> = {
  S: "seen",
  O: "outForDelivery",
  P: "paid",
  D: "delivered",
};

/**
 * Vendor: "A AGO4821" accept, "R 4821" reject, "C 4821" cooking, "K 4821" ready.
 */
const handleVendorCommand = async (
  e164: string,
  letter: keyof typeof vendorStatusMap,
  codeRaw: string
) => {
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
  const order = await findShopOrder(restaurant._id, suffix);

  if (!order) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: `No open order ending ${suffix} for your shop. Check the code and try again.`,
      relatedKind: "other",
    });
    return;
  }

  const newStatus = vendorStatusMap[letter];
  const result = await applyRestaurantOrderStatus({
    order,
    newStatus,
    actor: "shop_owner",
    userId: user._id,
    note:
      letter === "R"
        ? "Rejected via WhatsApp"
        : `Vendor WhatsApp command ${letter} ${suffix}`,
  });

  if (!result.ok) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: result.error,
      relatedOrderId: String(order._id),
      relatedKind: "shop",
    });
    return;
  }

  const labels: Record<string, string> = {
    received: "accepted",
    rejected: "rejected",
    preparing: "marked cooking",
    readyForPickup: "marked ready for pickup",
  };

  await enqueueWhatsAppText({
    toE164: e164,
    text: `Order …${suffix} ${labels[newStatus] || newStatus}. Customer and team go get updates.`,
    relatedOrderId: String(order._id),
    relatedKind: "shop",
  });
};

/**
 * Rider: "S 4821" at shop, "O 4821" out, "P 4821" paid, "D 4821" delivered.
 */
const handleRiderCommand = async (
  e164: string,
  letter: keyof typeof riderStatusMap,
  codeRaw: string
) => {
  const user = await findUserByPhone(e164);
  if (!user || user.role !== "delivery") {
    await enqueueWhatsAppText({
      toE164: e164,
      text: "This WhatsApp is not linked to a rider account. Sign in on the app first.",
      relatedKind: "other",
    });
    return;
  }

  const suffix = orderCodeSuffix(codeRaw);
  const order = await findRiderOrder(user._id, suffix);

  if (!order) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: `No assigned delivery ending ${suffix}. Check the code and try again.`,
      relatedKind: "other",
    });
    return;
  }

  const newStatus = riderStatusMap[letter];
  const result = await applyRestaurantOrderStatus({
    order,
    newStatus,
    actor: "delivery",
    userId: user._id,
    note: `Rider WhatsApp command ${letter} ${suffix}`,
  });

  if (!result.ok) {
    await enqueueWhatsAppText({
      toE164: e164,
      text: result.error,
      relatedOrderId: String(order._id),
      relatedKind: "shop",
    });
    return;
  }

  const labels: Record<string, string> = {
    seen: "marked at shop",
    outForDelivery: "out for delivery",
    paid: "marked paid",
    delivered: "delivered",
  };

  await enqueueWhatsAppText({
    toE164: e164,
    text: `Order …${suffix} ${labels[newStatus] || newStatus}.`,
    relatedOrderId: String(order._id),
    relatedKind: "shop",
  });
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

  sendAdminOrderAlert({
    kind: "static",
    reference: String(order.get("trackingId")),
    subtitle: "via WhatsApp",
    customer: { name: order.get("name"), phone: order.get("phoneNumber") },
    deliverTo: order.get("deliveryLocation"),
    request: text.slice(0, 2000),
    placedAt: order.get("createdAt"),
  }).catch((e) => logger.error({ err: e }, "Admin alert email failed"));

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

  const vendorCmd = text.match(/^\s*([AaRrCcKk])\s+([A-Za-z0-9-]{3,20})\s*$/);
  if (vendorCmd) {
    const letter = vendorCmd[1].toUpperCase() as keyof typeof vendorStatusMap;
    if (vendorStatusMap[letter]) {
      await handleVendorCommand(e164, letter, vendorCmd[2]);
      return;
    }
  }

  const riderCmd = text.match(/^\s*([SsOoPpDd])\s+([A-Za-z0-9-]{3,20})\s*$/);
  if (riderCmd) {
    const letter = riderCmd[1].toUpperCase() as keyof typeof riderStatusMap;
    if (riderStatusMap[letter]) {
      await handleRiderCommand(e164, letter, riderCmd[2]);
      return;
    }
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
