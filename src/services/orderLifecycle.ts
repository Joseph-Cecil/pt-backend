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

export const cancellationQuoteFor = (order: {
  status?: string;
  totalAmount?: number;
  deliveryFee?: number;
  tipGhs?: number;
  grandTotal?: number;
}): {
  refundGhs: number;
  itemsRefundGhs: number;
  deliveryRefundGhs: number;
  tipRefundGhs: number;
  vendorAccepted: boolean;
  riderCollected: boolean;
} => {
  const status = order.status || "pending";
  const items = Number(order.totalAmount) || 0;
  const delivery = Number(order.deliveryFee) || 0;
  const tip = Number(order.tipGhs) || 0;
  const vendorAccepted = !["pending", "placed"].includes(status);
  const riderCollected = ["outForDelivery", "paid", "delivered"].includes(status);

  const itemsRefundGhs = vendorAccepted ? 0 : items;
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
  };
};
