import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import AdCampaign from "../models/adCampaign";
import BinRequest from "../models/binRequest";
import Payout from "../models/payout";
import mongoose from "mongoose";
import { getMondaySundayRange } from "../utils/jobGuards";
import { settledBetween } from "../utils/settled";
import {
  listPersonnelWithWorkInWeek,
  resolveRiderShareRates,
  upsertRiderPayout,
} from "./weeklyPayouts";
import { buildPlatformLedgers, resolveLedgerRates } from "./platformLedgers";

export type FinancePeriod = "week" | "month" | "year";

const round2 = (n: number) => Math.round(n * 100) / 100;

type Line = {
  label: string;
  /** Gross fee / revenue customers paid on this line (platform-relevant). */
  count: number;
  grossGhs: number;
  /** Portion riders are entitled to. */
  riderShareGhs: number;
  /** Portion Ago keeps on this line. */
  platformShareGhs: number;
  /** Tips (shop only) — 100% rider, not platform. */
  tipsGhs?: number;
  note?: string;
};

/** Resolve [start, end] inclusive for week / calendar month / calendar year. */
export const resolveFinanceRange = (
  period: FinancePeriod,
  offset = 0,
  now = new Date()
): { start: Date; end: Date; label: string } => {
  const base = new Date(now);

  if (period === "week") {
    const { start: thisMon } = getMondaySundayRange(base);
    const start = new Date(thisMon);
    start.setDate(start.getDate() + offset * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    const label = `${start.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    })} – ${end.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })}`;
    return { start, end, label };
  }

  if (period === "month") {
    const start = new Date(base.getFullYear(), base.getMonth() + offset, 1, 0, 0, 0, 0);
    const end = new Date(base.getFullYear(), base.getMonth() + offset + 1, 0, 23, 59, 59, 999);
    const label = start.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    return { start, end, label };
  }

  // year
  const y = base.getFullYear() + offset;
  const start = new Date(y, 0, 1, 0, 0, 0, 0);
  const end = new Date(y, 11, 31, 23, 59, 59, 999);
  return { start, end, label: String(y) };
};

/** Every Mon–Sun range that overlaps [start, end]. */
export const listWeekRanges = (
  start: Date,
  end: Date
): Array<{ start: Date; end: Date; label: string }> => {
  const weeks: Array<{ start: Date; end: Date; label: string }> = [];
  let cursor = getMondaySundayRange(start).start;
  while (cursor <= end) {
    const wEnd = new Date(cursor);
    wEnd.setDate(wEnd.getDate() + 6);
    wEnd.setHours(23, 59, 59, 999);
    weeks.push({
      start: new Date(cursor),
      end: wEnd,
      label: `${cursor.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      })} – ${wEnd.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })}`,
    });
    cursor = new Date(cursor);
    cursor.setDate(cursor.getDate() + 7);
    if (weeks.length > 60) break;
  }
  return weeks;
};

type EmployeeWeekRow = {
  payoutId: string;
  personnelId: string;
  name: string;
  phone?: string;
  amountDueGhs: number;
  isPaid: boolean;
  paidAt?: Date | null;
  breakdown: {
    shopOrders: { count: number; earnings: number };
    staticOrders: { count: number; earnings: number };
    gasOrders: { count: number; earnings: number };
    wellnessOrders: { count: number; earnings: number };
    mobileMoneyTransactions: { count: number; earnings: number };
    tipsInShopEarningsGhs: number;
  };
};

/** Shop tips sit inside payout `shopOrders.earnings`; expose them separately. */
const tipsByPersonnelInWeek = async (
  personnelIds: string[],
  start: Date,
  end: Date
): Promise<Map<string, number>> => {
  const tips = new Map<string, number>();
  if (personnelIds.length === 0) return tips;

  const oids = personnelIds
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
  if (oids.length === 0) return tips;

  const rows = await Order.aggregate([
    {
      $match: {
        deliveryPersonnel: { $in: oids },
        status: { $in: ["paid", "delivered"] },
        ...settledBetween(start, end),
      },
    },
    {
      $group: {
        _id: "$deliveryPersonnel",
        tips: { $sum: { $ifNull: ["$tipGhs", 0] } },
      },
    },
  ]);

  for (const row of rows) {
    if (row?._id) tips.set(String(row._id), round2(Number(row.tips) || 0));
  }
  return tips;
};

/**
 * Per-week employee pay sheet — what to pay each rider for each Mon–Sun week
 * inside the finance period.
 */
export const buildEmployeePayrollWeeks = async (start: Date, end: Date) => {
  const ranges = listWeekRanges(start, end);
  const weeks = [];

  for (const w of ranges) {
    const ids = await listPersonnelWithWorkInWeek(w.start, w.end);

    // Always include settled payout rows even if no new work this refresh.
    const existing = await Payout.find({ weekStart: w.start }).populate(
      "deliveryPersonnel",
      "name phoneNumber whatsappNumber"
    );

    const byPersonnel = new Map<string, any>();
    for (const p of existing) {
      const key = String((p as any).deliveryPersonnel?._id ?? (p as any).deliveryPersonnel);
      byPersonnel.set(key, p);
    }

    for (const id of ids) {
      const payout = await upsertRiderPayout(
        new mongoose.Types.ObjectId(id),
        w.start,
        w.end
      );
      byPersonnel.set(id, payout);
    }

    const tipsByRider = await tipsByPersonnelInWeek(
      Array.from(byPersonnel.keys()),
      w.start,
      w.end
    );

    const employees: EmployeeWeekRow[] = Array.from(byPersonnel.values())
      .map((p: any) => {
        const person = p.deliveryPersonnel || {};
        const personnelId = String(person._id || p.deliveryPersonnel);
        const b = p.breakdown || {};
        return {
          payoutId: String(p._id),
          personnelId,
          name: person.name || "Rider",
          phone: person.phoneNumber || person.whatsappNumber || undefined,
          amountDueGhs: round2(Number(p.amountDue) || 0),
          isPaid: Boolean(p.isPaid),
          paidAt: p.paidAt || null,
          breakdown: {
            shopOrders: {
              count: Number(b.shopOrders?.count) || 0,
              earnings: round2(Number(b.shopOrders?.earnings) || 0),
            },
            staticOrders: {
              count: Number(b.staticOrders?.count) || 0,
              earnings: round2(Number(b.staticOrders?.earnings) || 0),
            },
            gasOrders: {
              count: Number(b.gasOrders?.count) || 0,
              earnings: round2(Number(b.gasOrders?.earnings) || 0),
            },
            wellnessOrders: {
              count: Number(b.wellnessOrders?.count) || 0,
              earnings: round2(Number(b.wellnessOrders?.earnings) || 0),
            },
            mobileMoneyTransactions: {
              count: Number(b.mobileMoneyTransactions?.count) || 0,
              earnings: round2(Number(b.mobileMoneyTransactions?.earnings) || 0),
            },
            tipsInShopEarningsGhs: tipsByRider.get(personnelId) || 0,
          },
        };
      })
      .filter((e) => e.amountDueGhs > 0 || e.isPaid)
      .sort((a, b) => b.amountDueGhs - a.amountDueGhs || a.name.localeCompare(b.name));

    if (employees.length === 0 && ranges.length > 1) continue;

    const totalOwedGhs = round2(employees.reduce((s, e) => s + e.amountDueGhs, 0));
    const totalPaidGhs = round2(
      employees.filter((e) => e.isPaid).reduce((s, e) => s + e.amountDueGhs, 0)
    );
    const totalUnpaidGhs = round2(totalOwedGhs - totalPaidGhs);

    weeks.push({
      weekStart: w.start,
      weekEnd: w.end,
      label: w.label,
      employeeCount: employees.length,
      totalOwedGhs,
      totalPaidGhs,
      totalUnpaidGhs,
      employees,
    });
  }

  // Newest week first
  weeks.reverse();
  return weeks;
};

const splitFee = (gross: number, riderPct: number) => {
  const riderShareGhs = round2(gross * riderPct);
  const platformShareGhs = round2(gross - riderShareGhs);
  return { riderShareGhs, platformShareGhs };
};

/**
 * Platform P&L for a period — Ago's money: fee splits, shopping fees, ads,
 * collected shelf fees and collected bin platform fees, less handler pay.
 * All goods (shop items, gas fill, wellness products) are pass-through.
 */
export const buildAdminFinance = async (
  period: FinancePeriod = "week",
  offset = 0
) => {
  const { start, end, label } = resolveFinanceRange(period, offset);
  const rates = await resolveRiderShareRates();
  const deliveryPct = rates.deliverySharePct;
  const mmPct = rates.mmSharePct;
  const ledgerRates = await resolveLedgerRates();
  const ledgers = await buildPlatformLedgers(start, end, listWeekRanges(start, end));

  const settledInRange = settledBetween(start, end);

  const [
    shopAgg,
    staticAgg,
    gasAgg,
    wellnessAgg,
    momoAgg,
    binAgg,
    advertAgg,
    payoutAgg,
  ] = await Promise.all([
    Order.aggregate([
      {
        $match: {
          ...settledInRange,
          status: { $in: ["paid", "delivered"] },
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          fees: { $sum: { $ifNull: ["$deliveryFee", 0] } },
          tips: { $sum: { $ifNull: ["$tipGhs", 0] } },
          itemSales: { $sum: { $ifNull: ["$totalAmount", 0] } },
        },
      },
    ]),
    StaticOrder.aggregate([
      {
        $match: {
          ...settledInRange,
          status: { $in: ["paid", "delivered"] },
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          deliveryFees: { $sum: { $ifNull: ["$quote.deliveryFeeGhs", 0] } },
          shoppingFees: { $sum: { $ifNull: ["$quote.shoppingFeeGhs", 0] } },
        },
      },
    ]),
    GasOrder.aggregate([
      { $match: { ...settledInRange, status: "delivered" } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          fees: { $sum: { $ifNull: ["$deliveryFee", 0] } },
          goods: {
            $sum: {
              $ifNull: [
                "$subtotal",
                {
                  $subtract: [
                    { $ifNull: ["$totalAmount", 0] },
                    { $ifNull: ["$deliveryFee", 0] },
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
    WellnessOrder.aggregate([
      { $match: { ...settledInRange, status: "delivered" } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          fees: { $sum: { $ifNull: ["$deliveryFee", 0] } },
          goods: {
            $sum: {
              $ifNull: [
                "$subtotal",
                {
                  $subtract: [
                    { $ifNull: ["$totalAmount", 0] },
                    { $ifNull: ["$deliveryFee", 0] },
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
    MobileMoneyRequest.aggregate([
      { $match: { ...settledInRange, status: "completed" } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          fees: { $sum: { $ifNull: ["$fee", 0] } },
        },
      },
    ]),
    BinRequest.aggregate([
      { $match: { ...settledInRange, status: "collected" } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          fees: { $sum: { $ifNull: ["$feeGhs", 0] } },
        },
      },
    ]),
    AdCampaign.aggregate([
      {
        $match: {
          paymentStatus: "paid",
          // Count campaigns that overlap the finance window
          startsAt: { $lte: end },
          endsAt: { $gte: start },
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          revenue: { $sum: { $ifNull: ["$priceGhs", 0] } },
        },
      },
    ]),
    Payout.aggregate([
      {
        $match: {
          weekStart: { $gte: start, $lte: end },
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          paidCount: { $sum: { $cond: ["$isPaid", 1, 0] } },
          paidGhs: {
            $sum: { $cond: ["$isPaid", { $ifNull: ["$amountDue", 0] }, 0] },
          },
          unpaidGhs: {
            $sum: {
              $cond: [{ $not: "$isPaid" }, { $ifNull: ["$amountDue", 0] }, 0],
            },
          },
          owedGhs: { $sum: { $ifNull: ["$amountDue", 0] } },
        },
      },
    ]),
  ]);

  const shop = shopAgg[0] || { count: 0, fees: 0, tips: 0, itemSales: 0 };
  const stat = staticAgg[0] || { count: 0, deliveryFees: 0, shoppingFees: 0 };
  const gas = gasAgg[0] || { count: 0, fees: 0, goods: 0 };
  const wellness = wellnessAgg[0] || { count: 0, fees: 0, goods: 0 };
  const momo = momoAgg[0] || { count: 0, fees: 0 };
  const bin = binAgg[0] || { count: 0, fees: 0 };
  const ads = advertAgg[0] || { count: 0, revenue: 0 };
  const payouts = payoutAgg[0] || {
    count: 0,
    paidCount: 0,
    paidGhs: 0,
    unpaidGhs: 0,
    owedGhs: 0,
  };

  const shopSplit = splitFee(Number(shop.fees) || 0, deliveryPct);
  const staticDelSplit = splitFee(Number(stat.deliveryFees) || 0, deliveryPct);
  const gasSplit = splitFee(Number(gas.fees) || 0, deliveryPct);
  const wellnessSplit = splitFee(Number(wellness.fees) || 0, deliveryPct);
  const momoSplit = splitFee(Number(momo.fees) || 0, mmPct);

  const shoppingGross = round2(Number(stat.shoppingFees) || 0);
  const gasGoods = round2(Number(gas.goods) || 0);
  const wellnessGoods = round2(Number(wellness.goods) || 0);
  const tipsGhs = round2(Number(shop.tips) || 0);
  const adsRevenue = round2(Number(ads.revenue) || 0);
  const binFees = round2(Number(bin.fees) || 0);
  const binCollectorKeepGhs = round2(binFees - binFees * ledgerRates.binPlatformFeePct);

  const shelf = ledgers.shopFees.totals;
  const binLedger = ledgers.binFees.totals;
  const handlerLedger = ledgers.handlerPay.totals;

  const lines: Record<string, Line> = {
    shopDelivery: {
      label: "Shop delivery fees",
      count: shop.count,
      grossGhs: round2(Number(shop.fees) || 0),
      riderShareGhs: shopSplit.riderShareGhs,
      platformShareGhs: shopSplit.platformShareGhs,
      tipsGhs,
      note: "Vendor item sales are not Ago income",
    },
    staticDelivery: {
      label: "Static delivery fees",
      count: stat.count,
      grossGhs: round2(Number(stat.deliveryFees) || 0),
      riderShareGhs: staticDelSplit.riderShareGhs,
      platformShareGhs: staticDelSplit.platformShareGhs,
    },
    staticShopping: {
      label: "Static shopping fees",
      count: stat.count,
      grossGhs: shoppingGross,
      riderShareGhs: 0,
      platformShareGhs: shoppingGross,
      note: "100% platform — not shared with riders",
    },
    gasDelivery: {
      label: "Gas fill delivery fees",
      count: gas.count,
      grossGhs: round2(Number(gas.fees) || 0),
      riderShareGhs: gasSplit.riderShareGhs,
      platformShareGhs: gasSplit.platformShareGhs,
    },
    wellnessDelivery: {
      label: "Wellness delivery fees",
      count: wellness.count,
      grossGhs: round2(Number(wellness.fees) || 0),
      riderShareGhs: wellnessSplit.riderShareGhs,
      platformShareGhs: wellnessSplit.platformShareGhs,
    },
    momoFees: {
      label: "MoMo service fees",
      count: momo.count,
      grossGhs: round2(Number(momo.fees) || 0),
      riderShareGhs: momoSplit.riderShareGhs,
      platformShareGhs: momoSplit.platformShareGhs,
      note: "Fee on the transfer — not the transfer amount",
    },
    binFees: {
      label: "Bin collection fees",
      count: bin.count,
      grossGhs: binFees,
      riderShareGhs: binCollectorKeepGhs,
      platformShareGhs: binLedger.paidGhs,
      note: `Booking fees only (collectors' gate price is theirs). Ago's share is ${round2(
        ledgerRates.binPlatformFeePct * 100
      )}%, owed weekly. Ago column = collected ₵${binLedger.paidGhs.toFixed(2)} of ₵${binLedger.totalGhs.toFixed(
        2
      )} owed (₵${binLedger.unpaidGhs.toFixed(2)} outstanding).`,
    },
    adverts: {
      label: "Paid ad campaigns",
      count: ads.count,
      grossGhs: adsRevenue,
      riderShareGhs: 0,
      platformShareGhs: adsRevenue,
    },
    weeklyShopFees: {
      label: "Weekly shop shelf fees",
      count: shelf.rows,
      grossGhs: shelf.totalGhs,
      riderShareGhs: 0,
      platformShareGhs: shelf.paidGhs,
      note: `Charged ₵${shelf.totalGhs.toFixed(2)} across ${shelf.rows} shop-weeks. Ago column = collected; ₵${shelf.unpaidGhs.toFixed(
        2
      )} outstanding.`,
    },
    handlerPay: {
      label: "Handler pay (expense)",
      count: handlerLedger.rows,
      grossGhs: 0,
      riderShareGhs: 0,
      platformShareGhs: -handlerLedger.totalGhs,
      note: `${round2(ledgerRates.handlerSharePct * 100)}% of Ago's share from each handler's team jobs. Paid ₵${handlerLedger.paidGhs.toFixed(
        2
      )}, unpaid ₵${handlerLedger.unpaidGhs.toFixed(2)}.`,
    },
  };

  // Pass-through goods (info only) — remitted by riders, owed onward to vendors / suppliers.
  const vendorPassThrough = {
    shopItemSalesGhs: round2(Number(shop.itemSales) || 0),
    gasGoodsGhs: gasGoods,
    wellnessGoodsGhs: wellnessGoods,
    note: "Shop item sales go to vendors. Gas fill and wellness goods go to the plant / supplier — Ago earns only the delivery fee.",
  };

  const feeRiderShare = round2(
    shopSplit.riderShareGhs +
      staticDelSplit.riderShareGhs +
      gasSplit.riderShareGhs +
      wellnessSplit.riderShareGhs +
      momoSplit.riderShareGhs
  );
  const riderEntitlementGhs = round2(feeRiderShare + tipsGhs);

  const platformEntitlementGhs = round2(
    shopSplit.platformShareGhs +
      staticDelSplit.platformShareGhs +
      shoppingGross +
      gasSplit.platformShareGhs +
      wellnessSplit.platformShareGhs +
      momoSplit.platformShareGhs +
      binLedger.paidGhs +
      adsRevenue +
      shelf.paidGhs
  );
  const handlerPayGhs = handlerLedger.totalGhs;
  const ownerKeepGhs = round2(platformEntitlementGhs - handlerPayGhs);

  const grossFeeRevenueGhs = round2(
    (Number(shop.fees) || 0) +
      (Number(stat.deliveryFees) || 0) +
      shoppingGross +
      (Number(gas.fees) || 0) +
      (Number(wellness.fees) || 0) +
      (Number(momo.fees) || 0) +
      binFees
  );

  const ridersPaidGhs = round2(Number(payouts.paidGhs) || 0);
  const ridersUnpaidGhs = round2(Number(payouts.unpaidGhs) || 0);
  const ridersOwedLedgerGhs = round2(Number(payouts.owedGhs) || 0);

  // Remit-all: riders hand over fees + tips (goods are passed on). Platform
  // entitlement is net of the rider split, so cash held before Monday pay is
  // entitlement + rider entitlement, minus rider and handler pay marked paid.
  const ownerAfterRiderPaymentsGhs = round2(
    platformEntitlementGhs + riderEntitlementGhs - ridersPaidGhs - handlerLedger.paidGhs
  );

  const payrollWeeks = await buildEmployeePayrollWeeks(start, end);

  return {
    period: {
      type: period,
      offset,
      start,
      end,
      label,
    },
    rates: {
      deliverySharePct: deliveryPct,
      mmSharePct: mmPct,
      platformDeliveryPct: round2(1 - deliveryPct),
      platformMmPct: round2(1 - mmPct),
      weeklyShopFeeGhs: ledgerRates.weeklyShopFeeGhs,
      binPlatformFeePct: ledgerRates.binPlatformFeePct,
      handlerSharePct: ledgerRates.handlerSharePct,
      perOrderBaseFee: rates.perOrderBaseFee,
    },
    summary: {
      grossServiceFeesGhs: grossFeeRevenueGhs,
      passThroughGoodsGhs: round2(
        (Number(shop.itemSales) || 0) + gasGoods + wellnessGoods
      ),
      platformEntitlementGhs,
      riderEntitlementGhs,
      feeRiderShareGhs: feeRiderShare,
      tipsToRidersGhs: tipsGhs,
      ridersPaidGhs,
      ridersUnpaidGhs,
      ridersOwedLedgerGhs,
      handlerPayGhs,
      handlerPaidGhs: handlerLedger.paidGhs,
      handlerUnpaidGhs: handlerLedger.unpaidGhs,
      shelfFeesChargedGhs: shelf.totalGhs,
      shelfFeesCollectedGhs: shelf.paidGhs,
      shelfFeesOutstandingGhs: shelf.unpaidGhs,
      binFeesOwedGhs: binLedger.totalGhs,
      binFeesCollectedGhs: binLedger.paidGhs,
      binFeesOutstandingGhs: binLedger.unpaidGhs,
      ownerKeepGhs,
      ownerAfterRiderPaymentsGhs,
      ownerKeepNote:
        "Owner keep is Ago's share of fees + shopping fees + ads + collected shelf and bin fees, minus handler pay. Cash after payments adds rider money still held and subtracts rider and handler pay marked paid.",
    },
    lines,
    vendorPassThrough,
    ledgers,
    payouts: {
      rows: Number(payouts.count) || 0,
      paidRows: Number(payouts.paidCount) || 0,
      paidGhs: ridersPaidGhs,
      unpaidGhs: ridersUnpaidGhs,
      owedGhs: ridersOwedLedgerGhs,
    },
    /** Week-by-week employee pay sheet (newest first). */
    payrollWeeks,
    jobsCompleted: {
      shop: shop.count,
      static: stat.count,
      gas: gas.count,
      wellness: wellness.count,
      momo: momo.count,
      bin: bin.count,
    },
  };
};
