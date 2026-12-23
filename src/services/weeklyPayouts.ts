import mongoose from "mongoose";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import Payout from "../models/payout";
import Settings from "../models/settings";
import { PAYOUT_CONFIG } from "../config/payoutConfig";
import { settledBetween } from "../utils/settled";
import { resolveServiceFeeConfig } from "./serviceFees";

type Line = { count: number; earnings: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Rider share rates — Settings (%) when set, else payoutConfig defaults. */
export const resolveRiderShareRates = async () => {
  const settings = await Settings.findOne()
    .select("deliveryFeePercentage mobileMoneyFeeSharePercentage defaultDeliveryFee")
    .lean();
  const deliveryPct =
    typeof (settings as any)?.deliveryFeePercentage === "number"
      ? (settings as any).deliveryFeePercentage / 100
      : PAYOUT_CONFIG.DELIVERY_SHARE_PCT;
  const mmPct =
    typeof (settings as any)?.mobileMoneyFeeSharePercentage === "number"
      ? (settings as any).mobileMoneyFeeSharePercentage / 100
      : PAYOUT_CONFIG.MM_SHARE_PCT;
  const perOrderBaseFee =
    typeof (settings as any)?.defaultDeliveryFee === "number"
      ? (settings as any).defaultDeliveryFee
      : PAYOUT_CONFIG.PER_ORDER_BASE_FEE;
  return {
    deliverySharePct: deliveryPct,
    mmSharePct: mmPct,
    perOrderBaseFee,
  };
};

const PAYABLE_STATIC_STATUSES = ["paid", "delivered"];

/**
 * Unquoted static orders have no delivery fee of their own. Returns the admin's
 * current buy-for-me fee to store on the order when it becomes payable, so
 * later Settings changes don't rewrite past earnings.
 */
export const staticFeeToLock = async (
  order: { quote?: { deliveryFeeGhs?: number | null } | null },
  nextStatus?: string
): Promise<number | null> => {
  if (!nextStatus || !PAYABLE_STATIC_STATUSES.includes(nextStatus)) return null;
  if (typeof order.quote?.deliveryFeeGhs === "number") return null;
  return (await resolveServiceFeeConfig()).staticDeliveryFeeGhs;
};

/** Rider share of delivery fees. Tips are 100% rider and added separately. */
const feeShare = (count: number, totalFees: number, pct: number): Line => ({
  count,
  earnings: round2(totalFees * pct),
});

const mmShare = (count: number, totalFees: number, pct: number): Line => ({
  count,
  earnings: round2(totalFees * pct),
});

export type RiderPayoutBreakdown = {
  ordersCount: number;
  deliveryFeeShare: number;
  serviceFeeShare: number;
  mmFeeShare: number;
  staticFeeShare: number;
  gasFeeShare: number;
  wellnessFeeShare: number;
  shopOrders: Line;
  mobileMoneyTransactions: Line;
  staticOrders: Line;
  gasOrders: Line;
  wellnessOrders: Line;
};

const emptyBreakdown = (): RiderPayoutBreakdown => ({
  ordersCount: 0,
  deliveryFeeShare: 0,
  serviceFeeShare: 0,
  mmFeeShare: 0,
  staticFeeShare: 0,
  gasFeeShare: 0,
  wellnessFeeShare: 0,
  shopOrders: { count: 0, earnings: 0 },
  mobileMoneyTransactions: { count: 0, earnings: 0 },
  staticOrders: { count: 0, earnings: 0 },
  gasOrders: { count: 0, earnings: 0 },
  wellnessOrders: { count: 0, earnings: 0 },
});

const amountDueOf = (b: RiderPayoutBreakdown) =>
  round2(
    b.deliveryFeeShare +
      b.mmFeeShare +
      b.staticFeeShare +
      b.gasFeeShare +
      b.wellnessFeeShare
  );

const matchAssigned = (personnelId: mongoose.Types.ObjectId, start: Date, end: Date) => ({
  deliveryPersonnel: personnelId,
  ...settledBetween(start, end),
});

export const computeRiderWeekBreakdown = async (
  personnelId: mongoose.Types.ObjectId,
  start: Date,
  end: Date
): Promise<{ amountDue: number; breakdown: RiderPayoutBreakdown }> => {
  const base = matchAssigned(personnelId, start, end);
  const rates = await resolveRiderShareRates();

  const [shopAgg] = await Order.aggregate([
    { $match: { ...base, status: { $in: ["paid", "delivered"] } } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        // Actual quoted delivery fee (loyalty-waived fees are 0 — correct).
        // Promo discounts are added back: Ago absorbs them, not the rider.
        totalFees: {
          $sum: {
            $add: [
              { $ifNull: ["$deliveryFee", rates.perOrderBaseFee] },
              { $ifNull: ["$promoDiscountGhs", 0] },
            ],
          },
        },
        // Tips (dash) are 100% rider, never commissioned.
        totalTips: { $sum: { $ifNull: ["$tipGhs", 0] } },
      },
    },
  ]);
  const [mmAgg] = await MobileMoneyRequest.aggregate([
    { $match: { ...base, status: "completed" } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        totalFees: { $sum: { $ifNull: ["$fee", 0] } },
      },
    },
  ]);
  const [staticAgg] = await StaticOrder.aggregate([
    { $match: { ...base, status: { $in: ["paid", "delivered"] } } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        totalFees: {
          $sum: { $ifNull: ["$quote.deliveryFeeGhs", rates.perOrderBaseFee] },
        },
      },
    },
  ]);
  const [gasAgg] = await GasOrder.aggregate([
    { $match: { ...base, status: "delivered" } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        totalFees: {
          $sum: { $add: [{ $ifNull: ["$deliveryFee", 10] }, { $ifNull: ["$promoDiscountGhs", 0] }] },
        },
      },
    },
  ]);
  const [wellnessAgg] = await WellnessOrder.aggregate([
    { $match: { ...base, status: "delivered" } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        totalFees: {
          $sum: { $add: [{ $ifNull: ["$deliveryFee", 15] }, { $ifNull: ["$promoDiscountGhs", 0] }] },
        },
      },
    },
  ]);

  const shopFee = feeShare(shopAgg?.count || 0, shopAgg?.totalFees || 0, rates.deliverySharePct);
  const tipShare = round2(shopAgg?.totalTips || 0);
  const shop: Line = {
    count: shopFee.count,
    earnings: round2(shopFee.earnings + tipShare),
  };
  const mm = mmShare(mmAgg?.count || 0, mmAgg?.totalFees || 0, rates.mmSharePct);
  const stat = feeShare(staticAgg?.count || 0, staticAgg?.totalFees || 0, rates.deliverySharePct);
  const gas = feeShare(gasAgg?.count || 0, gasAgg?.totalFees || 0, rates.deliverySharePct);
  const wellness = feeShare(
    wellnessAgg?.count || 0,
    wellnessAgg?.totalFees || 0,
    rates.deliverySharePct
  );

  const breakdown: RiderPayoutBreakdown = {
    ordersCount: shop.count,
    deliveryFeeShare: shop.earnings,
    serviceFeeShare: 0,
    mmFeeShare: mm.earnings,
    staticFeeShare: stat.earnings,
    gasFeeShare: gas.earnings,
    wellnessFeeShare: wellness.earnings,
    shopOrders: shop,
    mobileMoneyTransactions: mm,
    staticOrders: stat,
    gasOrders: gas,
    wellnessOrders: wellness,
  };

  return { amountDue: amountDueOf(breakdown), breakdown };
};

export const upsertRiderPayout = async (
  personnelId: mongoose.Types.ObjectId,
  start: Date,
  end: Date
) => {
  const { amountDue, breakdown } = await computeRiderWeekBreakdown(personnelId, start, end);

  // Key on weekStart only. Admin used to close the week on Saturday; riders
  // used Sunday. Matching on weekEnd would insert a second row and trip the
  // unique (deliveryPersonnel, weekStart) index.
  const settled = await Payout.findOne({
    deliveryPersonnel: personnelId,
    weekStart: start,
    isPaid: true,
  });
  if (settled) {
    await settled.populate("deliveryPersonnel");
    return settled;
  }

  const payout = await Payout.findOneAndUpdate(
    { deliveryPersonnel: personnelId, weekStart: start },
    {
      $setOnInsert: { currency: "GHS", isPaid: false },
      $set: { amountDue, breakdown, weekEnd: end },
    },
    { new: true, upsert: true }
  );
  await payout.populate("deliveryPersonnel");
  return payout;
};

export const listPersonnelWithWorkInWeek = async (start: Date, end: Date): Promise<string[]> => {
  const window = settledBetween(start, end);
  const [a, b, c, d, e] = await Promise.all([
    Order.distinct("deliveryPersonnel", { ...window, status: { $in: ["paid", "delivered"] } }),
    MobileMoneyRequest.distinct("deliveryPersonnel", { ...window, status: "completed" }),
    StaticOrder.distinct("deliveryPersonnel", { ...window, status: { $in: ["paid", "delivered"] } }),
    GasOrder.distinct("deliveryPersonnel", { ...window, status: "delivered" }),
    WellnessOrder.distinct("deliveryPersonnel", { ...window, status: "delivered" }),
  ]);
  const ids = new Set<string>();
  for (const list of [a, b, c, d, e]) {
    for (const id of list) {
      if (id) ids.add(String(id));
    }
  }
  return Array.from(ids);
};

export { emptyBreakdown };
