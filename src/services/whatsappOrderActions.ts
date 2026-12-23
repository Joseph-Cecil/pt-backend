import Order from "../models/order";
import {
  blockedUntilPriced,
  canDeliveryTransition,
  canShopTransition,
  isAwaitingShop,
  isValidStatus,
  PRICES_UNCONFIRMED_MESSAGE,
} from "../utils/orderStatus";
import { sendStatusUpdateNotifications } from "../utils/orderNotifications";
import { grantLoyaltyOnDelivered, stampJobTime } from "./orderLifecycle";
import { logger } from "../utils/logger";

export type WhatsAppStatusActor = "shop_owner" | "delivery" | "superadmin";

/**
 * Apply a validated shop/delivery status change from WhatsApp (or elsewhere)
 * and fire the same notification pipeline as the app.
 */
export const applyRestaurantOrderStatus = async (opts: {
  order: InstanceType<typeof Order>;
  newStatus: string;
  actor: WhatsAppStatusActor;
  userId?: unknown;
  note?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> => {
  const { order, newStatus, actor, userId, note } = opts;

  if (!isValidStatus(newStatus)) {
    return { ok: false, error: `Invalid status: ${newStatus}` };
  }

  const currentStatus = order.status || "pending";

  if (actor === "shop_owner") {
    if (!canShopTransition(currentStatus, newStatus, isAwaitingShop(order))) {
      return {
        ok: false,
        error: `Shop cannot move order from "${currentStatus}" to "${newStatus}"`,
      };
    }
  } else {
    if (!canDeliveryTransition(currentStatus, newStatus)) {
      return {
        ok: false,
        error: `Rider cannot move order from "${currentStatus}" to "${newStatus}"`,
      };
    }
  }

  if (blockedUntilPriced(order.get("awaitingPriceConfirmation"), newStatus)) {
    return { ok: false, error: `${PRICES_UNCONFIRMED_MESSAGE} You can do that in the app.` };
  }

  const oldStatus = currentStatus;
  order.status = newStatus as any;
  stampJobTime(order, newStatus);

  if (newStatus === "paid" && typeof order.grandTotal === "number") {
    order.paidAmount = order.grandTotal;
  }

  if (newStatus === "readyForPickup") {
    order.set("shopConfirmed", true);
    order.set("shopConfirmedAt", new Date());
  }

  if (newStatus === "rejected") {
    order.set("rejection", {
      rejectedAt: new Date(),
      reason: note || "Rejected via WhatsApp",
      rejectedBy: userId || null,
    });
  }

  if (!Array.isArray((order as any).statusHistory)) {
    (order as any).statusHistory = [];
  }
  (order as any).statusHistory.push({
    status: newStatus,
    timestamp: new Date(),
    updatedBy: userId || null,
    updatedByRole: actor,
    note: note || `Status updated via WhatsApp: ${oldStatus} → ${newStatus}`,
  });

  if (!order.get("channel")) {
    order.set("channel", "whatsapp");
  }

  await order.save();

  if (oldStatus !== "delivered" && newStatus === "delivered") {
    await grantLoyaltyOnDelivered(order.user);
  }

  try {
    await sendStatusUpdateNotifications(order, oldStatus, "restaurant_order");
  } catch (err) {
    logger.error({ err, orderId: order._id }, "WhatsApp status notify failed");
  }

  return { ok: true };
};
