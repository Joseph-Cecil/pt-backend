import Order from "../models/order";
import AdCampaign from "../models/adCampaign";
import ShopPayout from "../models/shopPayout";
import Settings from "../models/settings";
import { PAYOUT_CONFIG } from "../config/payoutConfig";
import { getMondaySundayRange } from "../utils/jobGuards";
import { settledBetween } from "../utils/settled";
import { upsertShopWeekPayout } from "./shopPayouts";
import { resolveRiderShareRates } from "./weeklyPayouts";
import Restaurant from "../models/restaurant";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Screen 20 ink banner + analytics dimensions (paid/delivered for money).
 */
export const buildAdminOverview = async () => {
  const { start: weekStart, end: weekEnd } = getMondaySundayRange();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [
    pending,
    deliveredWeek,
    paidDeliveredWeek,
    advertAgg,
    riderRates,
  ] = await Promise.all([
    Order.countDocuments({
      status: { $in: ["pending", "placed", "received", "preparing", "readyForPickup", "seen", "inProgress", "outForDelivery"] },
      "rejection.rejectedAt": { $exists: false },
    }),
    Order.countDocuments({
      status: "delivered",
      ...settledBetween(weekStart, weekEnd),
    }),
    Order.find({
      status: { $in: ["paid", "delivered"] },
      ...settledBetween(weekStart, weekEnd),
    }).select("totalAmount deliveryFee grandTotal paidAmount status deliveryDetails createdAt updatedAt"),
    AdCampaign.aggregate([
      {
        $match: {
          paymentStatus: "paid",
          startsAt: { $lte: weekEnd },
          endsAt: { $gte: weekStart },
        },
      },
      { $group: { _id: null, revenue: { $sum: "$priceGhs" }, count: { $sum: 1 } } },
    ]),
    resolveRiderShareRates(),
  ]);

  let collectedGhs = 0;
  let deliveryFeesGhs = 0;
  let itemSalesGhs = 0;
  for (const o of paidDeliveredWeek) {
    collectedGhs += Number((o as any).paidAmount ?? (o as any).grandTotal ?? 0) || 0;
    deliveryFeesGhs += Number((o as any).deliveryFee) || 0;
    itemSalesGhs += Number((o as any).totalAmount) || 0;
  }

  // Platform share of delivery fees (what Ago keeps after paying riders).
  const deliveryEarningsGhs = round2(
    deliveryFeesGhs * (1 - riderRates.deliverySharePct)
  );
  const shopCommissionGhs = round2(itemSalesGhs * PAYOUT_CONFIG.VENDOR_COMMISSION_PCT);
  const advertRevenueGhs = round2(Number(advertAgg[0]?.revenue) || 0);

  let weeklyShopFeeGhs = PAYOUT_CONFIG.WEEKLY_SHOP_FEE_GHS;
  const settings = await Settings.findOne().select("weeklyShopFeeGhs").lean();
  if (settings && typeof (settings as any).weeklyShopFeeGhs === "number") {
    weeklyShopFeeGhs = (settings as any).weeklyShopFeeGhs;
  }

  // By area (delivery neighbourhood)
  const byAreaMap: Record<string, { orders: number; revenueGhs: number }> = {};
  for (const o of paidDeliveredWeek) {
    const area = (o as any).deliveryDetails?.areaName || "Unknown";
    if (!byAreaMap[area]) byAreaMap[area] = { orders: 0, revenueGhs: 0 };
    byAreaMap[area].orders += 1;
    byAreaMap[area].revenueGhs += Number((o as any).paidAmount ?? (o as any).grandTotal) || 0;
  }
  const byArea = Object.entries(byAreaMap)
    .map(([area, v]) => ({ area, orders: v.orders, revenueGhs: round2(v.revenueGhs) }))
    .sort((a, b) => b.orders - a.orders);

  // Hourly peaks (createdAt hour, local)
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }));
  for (const o of paidDeliveredWeek) {
    const h = new Date((o as any).createdAt || (o as any).updatedAt).getHours();
    hourly[h].orders += 1;
  }

  const byLine = {
    shop: {
      orders: paidDeliveredWeek.length,
      itemSalesGhs: round2(itemSalesGhs),
      commissionGhs: shopCommissionGhs,
      deliveryPlatformShareGhs: deliveryEarningsGhs,
    },
    adverts: {
      campaigns: Number(advertAgg[0]?.count) || 0,
      revenueGhs: advertRevenueGhs,
    },
  };

  return {
    weekStart,
    weekEnd,
    banner: {
      collectedGhs: round2(collectedGhs),
      pending,
      delivered: deliveredWeek,
      deliveryEarningsGhs,
      shopCommissionGhs,
      advertRevenueGhs,
    },
    rates: {
      deliverySharePct: riderRates.deliverySharePct,
      vendorCommissionPct: PAYOUT_CONFIG.VENDOR_COMMISSION_PCT,
      mmSharePct: riderRates.mmSharePct,
      perOrderBaseFee: riderRates.perOrderBaseFee,
      weeklyShopFeeGhs,
    },
    analytics: { byLine, byArea, hourly },
  };
};

/** Ensure every verified shop has a current-week ShopPayout row, then list. */
export const listAdminShopPayouts = async (weekFrom?: Date) => {
  const { start, end } = getMondaySundayRange(weekFrom || new Date());
  const shops = await Restaurant.find({ verified: true, disabled: { $ne: true } }).select("_id");
  for (const s of shops) {
    await upsertShopWeekPayout(s._id as any, start, end);
  }
  const payouts = await ShopPayout.find({ weekStart: start })
    .populate("restaurant", "restaurantName areaName +momoPayout")
    .sort({ amountDue: -1 });
  return { weekStart: start, weekEnd: end, payouts };
};
