import User from "../models/user";
import { grantReferralOnFirstDelivered } from "./referral";

export const LOYALTY_EVERY_N = 5;

/** Stamp lifecycle timestamps used by handler analytics (screen 50). */
export const stampJobTime = (order: any, status: string): void => {
  const now = new Date();
  if (status === "received" && !order.acceptedAt) order.acceptedAt = now;
  if (status === "seen" && !order.arrivedAtShopAt) order.arrivedAtShopAt = now;
  if (status === "outForDelivery" && !order.pickedUpAt) order.pickedUpAt = now;
  if (status === "paid" && !order.arrivedAtCustomerAt) order.arrivedAtCustomerAt = now;
  if (status === "delivered" && !order.deliveredAt) order.deliveredAt = now;
};

/**
 * Every 5th delivered shop order earns one free-delivery credit.
 * Idempotent on a given order via loyaltyCounted flag... we count only on the
 * transition into delivered (caller must check previous status).
 */
export const grantLoyaltyOnDelivered = async (userId: unknown): Promise<void> => {
  if (!userId) return;
  const id =
    typeof userId === "object" && userId !== null && "_id" in (userId as object)
      ? (userId as { _id: unknown })._id
      : userId;
  const user = await User.findById(id);
  if (!user) return;
  const next = (user.get("completedOrdersCount") || 0) + 1;
  user.set("completedOrdersCount", next);
  if (next % LOYALTY_EVERY_N === 0) {
    user.set("freeDeliveryCredits", (user.get("freeDeliveryCredits") || 0) + 1);
  }
  await user.save();
  await grantReferralOnFirstDelivered(user._id);
};

/** Statuses in which the shop has not yet accepted — the customer can still cancel freely. */
export const CUSTOMER_CANCELLABLE_STATUSES = ["pending", "placed"] as const;

const CANCEL_TERMINAL_STATUSES = ["paid", "delivered", "cancelled", "rejected"];

/** Shown when a customer tries to cancel after the shop has accepted. */
export const CUSTOMER_CANCEL_LOCKED_MESSAGE =
  "The shop has accepted this order, so it can no longer be cancelled here. Tap Help and we'll sort it out.";

/**
 * Whether the customer themselves may cancel an order.
 *
 * Free cancellation ends the moment the shop accepts (`received`): from then
 * on the shop may have bought ingredients and started work. One exception:
 * while custom-item prices are still unconfirmed the customer has not agreed
 * the final price, so cancellation stays open until the shop confirms it.
 * Superadmins bypass this (support override for genuine problems) but are
 * still bound by the terminal-status check in the controller.
 */
export const customerCanCancelOrder = (order: {
  status?: string;
  awaitingPriceConfirmation?: boolean;
}): boolean => {
  const status = order.status || "pending";
  if (CANCEL_TERMINAL_STATUSES.includes(status)) return false;
  if ((CUSTOMER_CANCELLABLE_STATUSES as readonly string[]).includes(status)) return true;
  return Boolean(order.awaitingPriceConfirmation);
};

export const cancellationQuoteFor = (order: {
  status?: string;
  totalAmount?: number;
  deliveryFee?: number;
  tipGhs?: number;
  grandTotal?: number;
  awaitingPriceConfirmation?: boolean;
}): {
  refundGhs: number;
  itemsRefundGhs: number;
  deliveryRefundGhs: number;
  tipRefundGhs: number;
  vendorAccepted: boolean;
  riderCollected: boolean;
  awaitingPriceConfirmation: boolean;
} => {
  const status = order.status || "pending";
  const items = Number(order.totalAmount) || 0;
  const delivery = Number(order.deliveryFee) || 0;
  const tip = Number(order.tipGhs) || 0;
  const vendorAccepted = !["pending", "placed"].includes(status);
  const riderCollected = ["outForDelivery", "paid", "delivered"].includes(status);
  // Prices not yet agreed, so the customer cancels under the exception above
  // with the items refunded in full — the shop confirms prices before it
  // should spend money preparing them.
  const awaitingPriceConfirmation = Boolean(order.awaitingPriceConfirmation);

  const itemsRefundGhs = vendorAccepted && !awaitingPriceConfirmation ? 0 : items;
  const deliveryRefundGhs = riderCollected ? 0 : delivery;
  const tipRefundGhs = status === "delivered" ? 0 : tip;
  const refundGhs = Math.round((itemsRefundGhs + deliveryRefundGhs + tipRefundGhs) * 100) / 100;

  return {
    refundGhs,
    itemsRefundGhs,
    deliveryRefundGhs,
    tipRefundGhs,
    vendorAccepted,
    riderCollected,
    awaitingPriceConfirmation,
  };
};
