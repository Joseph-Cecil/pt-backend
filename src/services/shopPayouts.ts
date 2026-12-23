import mongoose from "mongoose";
import Order from "../models/order";
import Restaurant from "../models/restaurant";
import ShopPayout from "../models/shopPayout";
import { PAYOUT_CONFIG } from "../config/payoutConfig";
import { getMondaySundayRange } from "../utils/jobGuards";
import { settledBetween } from "../utils/settled";

const round2 = (n: number) => Math.round(n * 100) / 100;

export type ShopWeekLine = {
  orderId: mongoose.Types.ObjectId;
  trackingHint: string;
  itemsGhs: number;
  commissionGhs: number;
  netGhs: number;
  deliveredAt?: Date;
};

export const computeShopWeek = async (
  restaurantId: mongoose.Types.ObjectId,
  start: Date,
  end: Date
) => {
  const pct = PAYOUT_CONFIG.VENDOR_COMMISSION_PCT;
  const orders = await Order.find({
    restaurant: restaurantId,
    status: { $in: ["paid", "delivered"] },
    ...settledBetween(start, end),
  }).select("_id totalAmount deliveredAt settledAt createdAt");

  const lines: ShopWeekLine[] = orders.map((o) => {
    const itemsGhs = round2(Number(o.totalAmount) || 0);
    const commissionGhs = round2(itemsGhs * pct);
    return {
      orderId: o._id as mongoose.Types.ObjectId,
      trackingHint: String(o._id).slice(-6).toUpperCase(),
      itemsGhs,
      commissionGhs,
      netGhs: round2(itemsGhs - commissionGhs),
      deliveredAt: (o as any).deliveredAt || o.get("settledAt"),
    };
  });

  const grossSalesGhs = round2(lines.reduce((s, l) => s + l.itemsGhs, 0));
  const commissionGhs = round2(lines.reduce((s, l) => s + l.commissionGhs, 0));
  const amountDue = round2(grossSalesGhs - commissionGhs);

  return {
    grossSalesGhs,
    commissionPct: pct,
    commissionGhs,
    amountDue,
    ordersCount: lines.length,
    lines,
  };
};

export const upsertShopWeekPayout = async (
  restaurantId: mongoose.Types.ObjectId,
  start?: Date,
  end?: Date
) => {
  const range = start && end ? { start, end } : getMondaySundayRange(start || new Date());
  const weekStart = range.start;
  const weekEnd = range.end;
  const computed = await computeShopWeek(restaurantId, weekStart, weekEnd);
  const restaurant = await Restaurant.findById(restaurantId).select("+momoPayout");

  const doc = await ShopPayout.findOneAndUpdate(
    { restaurant: restaurantId, weekStart },
    {
      $set: {
        weekEnd,
        ...computed,
        momoPayout: restaurant?.get("momoPayout") || {},
        currency: "GHS",
      },
      $setOnInsert: {
        isPaid: false,
        momoRef: "",
      },
    },
    { upsert: true, new: true }
  );
  return doc;
};

export const listShopPayouts = async (restaurantId: mongoose.Types.ObjectId, limit = 12) => {
  // Refresh current week so the vendor always sees live numbers
  await upsertShopWeekPayout(restaurantId);
  return ShopPayout.find({ restaurant: restaurantId }).sort({ weekStart: -1 }).limit(limit);
};
