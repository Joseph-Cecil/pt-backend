import mongoose from "mongoose";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import BinRequest from "../models/binRequest";
import Restaurant from "../models/restaurant";
import Settings from "../models/settings";
import User from "../models/user";
import ShopFeeCharge from "../models/shopFeeCharge";
import BinPlatformFee from "../models/binPlatformFee";
import HandlerPayout from "../models/handlerPayout";
import { PAYOUT_CONFIG } from "../config/payoutConfig";
import { getMondaySundayRange } from "../utils/jobGuards";
import { settledBetween } from "../utils/settled";
import { resolveRiderShareRates } from "./weeklyPayouts";

const round2 = (n: number) => Math.round(n * 100) / 100;

export type LedgerKind = "shopFee" | "binFee" | "handlerPay";

export type LedgerRow = {
  id: string;
  name: string;
  detail: string;
  amountGhs: number;
  isPaid: boolean;
  paidAt: Date | null;
};

export type LedgerWeek = {
  weekStart: Date;
  weekEnd: Date;
  label: string;
  totalGhs: number;
  paidGhs: number;
  unpaidGhs: number;
  rows: LedgerRow[];
};

export const resolveLedgerRates = async () => {
  const settings = await Settings.findOne()
    .select("weeklyShopFeeGhs binPlatformFeePercentage handlerSharePercentage")
    .lean();
  const s = (settings || {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  return {
    weeklyShopFeeGhs: num(s.weeklyShopFeeGhs) ?? PAYOUT_CONFIG.WEEKLY_SHOP_FEE_GHS,
    binPlatformFeePct:
      num(s.binPlatformFeePercentage) != null
        ? (s.binPlatformFeePercentage as number) / 100
        : PAYOUT_CONFIG.BIN_PLATFORM_FEE_PCT,
    handlerSharePct:
      num(s.handlerSharePercentage) != null
        ? (s.handlerSharePercentage as number) / 100
        : PAYOUT_CONFIG.HANDLER_SHARE_PCT,
  };
};

/* ------------------------------------------------------------------ */
/* Shelf fees                                                          */
/* ------------------------------------------------------------------ */

/** A fee change re-prices the current week's unpaid charges; paid and past weeks keep their amount. */
export const repriceCurrentWeekShopFees = async () => {
  const { start } = getMondaySundayRange();
  const { weeklyShopFeeGhs } = await resolveLedgerRates();
  await ShopFeeCharge.updateMany(
    { weekStart: start, isPaid: false, amountGhs: { $ne: weeklyShopFeeGhs } },
    { $set: { amountGhs: weeklyShopFeeGhs } }
  );
};

/** Create the week's shelf-fee charge for every verified, enabled shop. */
export const chargeShopFeesForWeek = async (weekStart?: Date) => {
  const { start, end } = getMondaySundayRange(weekStart || new Date());
  const { weeklyShopFeeGhs } = await resolveLedgerRates();
  if (start.getTime() === getMondaySundayRange().start.getTime()) {
    await repriceCurrentWeekShopFees();
  }
  const shops = await Restaurant.find({ verified: true, disabled: { $ne: true } }).select("_id");
  if (shops.length > 0 && weeklyShopFeeGhs > 0) {
    await ShopFeeCharge.bulkWrite(
      shops.map((s) => ({
        updateOne: {
          filter: { restaurant: s._id, weekStart: start },
          update: {
            $setOnInsert: {
              restaurant: s._id,
              weekStart: start,
              weekEnd: end,
              amountGhs: weeklyShopFeeGhs,
              currency: "GHS",
              isPaid: false,
              paidAt: null,
            },
          },
          upsert: true,
        },
      }))
    );
  }
  return { weekStart: start, weekEnd: end, shops: shops.length, amountGhs: weeklyShopFeeGhs };
};

/* ------------------------------------------------------------------ */
/* Bin collector platform fees                                         */
/* ------------------------------------------------------------------ */

export const upsertBinFeesForWeek = async (start: Date, end: Date) => {
  const { binPlatformFeePct } = await resolveLedgerRates();
  const groups = await BinRequest.aggregate([
    {
      $match: {
        status: "collected",
        $and: [
          settledBetween(start, end),
          { $or: [{ collectorUser: { $ne: null } }, { collectorPartner: { $ne: null } }] },
        ],
      },
    },
    {
      $group: {
        _id: { user: "$collectorUser", partner: "$collectorPartner" },
        jobs: { $sum: 1 },
        gross: {
          $sum: { $add: [{ $ifNull: ["$feeGhs", 0] }, { $ifNull: ["$promoDiscountGhs", 0] }] },
        },
        promo: { $sum: { $ifNull: ["$promoDiscountGhs", 0] } },
      },
    },
  ]);

  for (const g of groups) {
    const userId = g._id?.user || null;
    const partnerId = userId ? null : g._id?.partner || null;
    const collectorKey = userId ? `user:${userId}` : `partner:${partnerId}`;
    const settled = await BinPlatformFee.findOne({ collectorKey, weekStart: start, isPaid: true });
    if (settled) continue;
    const gross = round2(Number(g.gross) || 0);
    // Collector only took the discounted fee in cash, and Ago absorbs the
    // promo — so it comes off what they owe (can go negative = Ago owes them).
    const promoDiscountGhs = round2(Number(g.promo) || 0);
    await BinPlatformFee.findOneAndUpdate(
      { collectorKey, weekStart: start },
      {
        $set: {
          collectorUser: userId,
          collectorPartner: partnerId,
          weekEnd: end,
          jobsCount: Number(g.jobs) || 0,
          grossCollectedGhs: gross,
          feePct: binPlatformFeePct,
          promoDiscountGhs,
          amountDue: round2(gross * binPlatformFeePct - promoDiscountGhs),
        },
        $setOnInsert: { currency: "GHS", isPaid: false, paidAt: null },
      },
      { upsert: true }
    );
  }
};

/** Collector's own platform-fee sheet, current week refreshed. */
export const listCollectorBinFees = async (userId: mongoose.Types.ObjectId, limit = 8) => {
  const { start, end } = getMondaySundayRange();
  await upsertBinFeesForWeek(start, end);
  const { binPlatformFeePct } = await resolveLedgerRates();
  const fees = await BinPlatformFee.find({ collectorKey: `user:${userId}` })
    .sort({ weekStart: -1 })
    .limit(limit)
    .lean();
  return { feePct: binPlatformFeePct, fees };
};

/* ------------------------------------------------------------------ */
/* Handler pay                                                         */
/* ------------------------------------------------------------------ */

/** Ago's platform share from jobs done by these riders in [start, end]. */
export const computeTeamPlatformShare = async (
  riderIds: mongoose.Types.ObjectId[],
  start: Date,
  end: Date
) => {
  if (riderIds.length === 0) return { jobs: 0, platformShareGhs: 0 };
  const rates = await resolveRiderShareRates();
  const base = {
    deliveryPersonnel: { $in: riderIds },
    ...settledBetween(start, end),
  };
  const sumOf = async (model: mongoose.Model<any>, match: object, fee: object, extra?: object) => {
    const [row] = await model.aggregate([
      { $match: { ...base, ...match } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          fees: { $sum: fee },
          extra: { $sum: extra || 0 },
        },
      },
    ]);
    return { count: Number(row?.count) || 0, fees: Number(row?.fees) || 0, extra: Number(row?.extra) || 0 };
  };

  const [shop, stat, gas, wellness, momo] = await Promise.all([
    sumOf(
      Order,
      { status: { $in: ["paid", "delivered"] } },
      { $add: [{ $ifNull: ["$deliveryFee", rates.perOrderBaseFee] }, { $ifNull: ["$promoDiscountGhs", 0] }] }
    ),
    sumOf(
      StaticOrder,
      { status: { $in: ["paid", "delivered"] } },
      { $ifNull: ["$quote.deliveryFeeGhs", rates.perOrderBaseFee] },
      { $ifNull: ["$quote.shoppingFeeGhs", 0] }
    ),
    sumOf(
      GasOrder,
      { status: "delivered" },
      { $add: [{ $ifNull: ["$deliveryFee", 10] }, { $ifNull: ["$promoDiscountGhs", 0] }] }
    ),
    sumOf(
      WellnessOrder,
      { status: "delivered" },
      { $add: [{ $ifNull: ["$deliveryFee", 15] }, { $ifNull: ["$promoDiscountGhs", 0] }] }
    ),
    sumOf(MobileMoneyRequest, { status: "completed" }, { $ifNull: ["$fee", 0] }),
  ]);

  const deliveryFees = shop.fees + stat.fees + gas.fees + wellness.fees;
  const platformShareGhs = round2(
    deliveryFees * (1 - rates.deliverySharePct) + stat.extra + momo.fees * (1 - rates.mmSharePct)
  );
  return {
    jobs: shop.count + stat.count + gas.count + wellness.count + momo.count,
    platformShareGhs,
  };
};

/**
 * Team membership is the rider's current handlerId — moving a rider mid-week
 * moves that week's jobs to the new handler until the row is marked paid.
 */
export const upsertHandlerPayout = async (
  handlerId: mongoose.Types.ObjectId,
  start: Date,
  end: Date
) => {
  const settled = await HandlerPayout.findOne({ handler: handlerId, weekStart: start, isPaid: true });
  if (settled) return settled;

  const { handlerSharePct } = await resolveLedgerRates();
  const riders = await User.find({ role: "delivery", handlerId }).select("_id");
  const riderIds = riders.map((r) => r._id as mongoose.Types.ObjectId);
  const team = await computeTeamPlatformShare(riderIds, start, end);

  return HandlerPayout.findOneAndUpdate(
    { handler: handlerId, weekStart: start },
    {
      $set: {
        weekEnd: end,
        ridersCount: riderIds.length,
        jobsCount: team.jobs,
        teamPlatformShareGhs: team.platformShareGhs,
        sharePct: handlerSharePct,
        amountDue: round2(team.platformShareGhs * handlerSharePct),
      },
      $setOnInsert: { currency: "GHS", isPaid: false, paidAt: null },
    },
    { upsert: true, new: true }
  );
};

export const upsertHandlerPayoutsForWeek = async (start: Date, end: Date) => {
  const handlers = await User.find({ role: "handler" }).select("_id");
  for (const h of handlers) {
    await upsertHandlerPayout(h._id as mongoose.Types.ObjectId, start, end);
  }
};

/** Handler's own pay sheet, current week refreshed. */
export const listHandlerPayouts = async (handlerId: mongoose.Types.ObjectId, limit = 8) => {
  const { start, end } = getMondaySundayRange();
  await upsertHandlerPayout(handlerId, start, end);
  return HandlerPayout.find({ handler: handlerId }).sort({ weekStart: -1 }).limit(limit).lean();
};

/* ------------------------------------------------------------------ */
/* Finance views                                                       */
/* ------------------------------------------------------------------ */

const weekLabel = (start: Date, end: Date) =>
  `${start.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${end.toLocaleDateString(
    "en-GB",
    { day: "numeric", month: "short", year: "numeric" }
  )}`;

const groupByWeek = (rows: Array<LedgerRow & { weekStart: Date; weekEnd: Date }>): LedgerWeek[] => {
  const byWeek = new Map<number, LedgerWeek>();
  for (const r of rows) {
    const key = new Date(r.weekStart).getTime();
    let w = byWeek.get(key);
    if (!w) {
      w = {
        weekStart: r.weekStart,
        weekEnd: r.weekEnd,
        label: weekLabel(new Date(r.weekStart), new Date(r.weekEnd)),
        totalGhs: 0,
        paidGhs: 0,
        unpaidGhs: 0,
        rows: [],
      };
      byWeek.set(key, w);
    }
    const { weekStart: _ws, weekEnd: _we, ...row } = r;
    w.rows.push(row);
    w.totalGhs = round2(w.totalGhs + row.amountGhs);
    if (row.isPaid) w.paidGhs = round2(w.paidGhs + row.amountGhs);
    else w.unpaidGhs = round2(w.unpaidGhs + row.amountGhs);
  }
  return Array.from(byWeek.values())
    .map((w) => ({ ...w, rows: w.rows.sort((a, b) => b.amountGhs - a.amountGhs || a.name.localeCompare(b.name)) }))
    .sort((a, b) => new Date(b.weekStart).getTime() - new Date(a.weekStart).getTime());
};

const totalsOf = (weeks: LedgerWeek[]) => ({
  totalGhs: round2(weeks.reduce((s, w) => s + w.totalGhs, 0)),
  paidGhs: round2(weeks.reduce((s, w) => s + w.paidGhs, 0)),
  unpaidGhs: round2(weeks.reduce((s, w) => s + w.unpaidGhs, 0)),
  rows: weeks.reduce((s, w) => s + w.rows.length, 0),
});

/**
 * Refresh activity-based ledgers for weeks in [start, end] that have begun,
 * charge the current week's shelf fees, then return all three ledgers.
 * Past shelf-fee weeks are never back-charged automatically.
 */
export const buildPlatformLedgers = async (start: Date, end: Date, weekRanges: Array<{ start: Date; end: Date }>) => {
  const now = new Date();
  const current = getMondaySundayRange(now);
  if (current.start >= start && current.start <= end) {
    await chargeShopFeesForWeek(current.start);
  }
  for (const w of weekRanges) {
    if (w.start > now) continue;
    await upsertBinFeesForWeek(w.start, w.end);
    await upsertHandlerPayoutsForWeek(w.start, w.end);
  }

  const inRange = { weekStart: { $gte: start, $lte: end } };
  const [shopFees, binFees, handlerPays] = await Promise.all([
    ShopFeeCharge.find(inRange).populate("restaurant", "restaurantName areaName").lean(),
    BinPlatformFee.find(inRange)
      .populate("collectorUser", "name")
      .populate("collectorPartner", "name")
      .lean(),
    HandlerPayout.find(inRange).populate("handler", "name email").lean(),
  ]);

  const shopWeeks = groupByWeek(
    shopFees.map((c: any) => ({
      id: String(c._id),
      name: c.restaurant?.restaurantName || "Shop",
      detail: c.restaurant?.areaName || "",
      amountGhs: round2(Number(c.amountGhs) || 0),
      isPaid: Boolean(c.isPaid),
      paidAt: c.paidAt || null,
      weekStart: c.weekStart,
      weekEnd: c.weekEnd,
    }))
  );

  const binWeeks = groupByWeek(
    binFees
      .filter((b: any) => (Number(b.amountDue) || 0) > 0 || b.isPaid)
      .map((b: any) => ({
        id: String(b._id),
        name: b.collectorUser?.name || b.collectorPartner?.name || "Collector",
        detail: `${b.jobsCount || 0} bins · ₵${round2(Number(b.grossCollectedGhs) || 0).toFixed(2)} collected · ${round2(
          (Number(b.feePct) || 0) * 100
        )}%${b.collectorPartner ? " · partner" : ""}`,
        amountGhs: round2(Number(b.amountDue) || 0),
        isPaid: Boolean(b.isPaid),
        paidAt: b.paidAt || null,
        weekStart: b.weekStart,
        weekEnd: b.weekEnd,
      }))
  );

  const handlerWeeks = groupByWeek(
    handlerPays
      .filter((h: any) => (Number(h.amountDue) || 0) > 0 || h.isPaid)
      .map((h: any) => ({
        id: String(h._id),
        name: h.handler?.name || h.handler?.email || "Handler",
        detail: `${h.ridersCount || 0} riders · ${h.jobsCount || 0} jobs · ₵${round2(
          Number(h.teamPlatformShareGhs) || 0
        ).toFixed(2)} team platform share · ${round2((Number(h.sharePct) || 0) * 100)}%`,
        amountGhs: round2(Number(h.amountDue) || 0),
        isPaid: Boolean(h.isPaid),
        paidAt: h.paidAt || null,
        weekStart: h.weekStart,
        weekEnd: h.weekEnd,
      }))
  );

  return {
    shopFees: { weeks: shopWeeks, totals: totalsOf(shopWeeks) },
    binFees: { weeks: binWeeks, totals: totalsOf(binWeeks) },
    handlerPay: { weeks: handlerWeeks, totals: totalsOf(handlerWeeks) },
  };
};

const LEDGER_MODELS: Record<LedgerKind, mongoose.Model<any>> = {
  shopFee: ShopFeeCharge,
  binFee: BinPlatformFee,
  handlerPay: HandlerPayout,
};

export const toggleLedgerPaid = async (kind: LedgerKind, id: string) => {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const doc = await LEDGER_MODELS[kind].findById(id);
  if (!doc) return null;
  doc.set("isPaid", !doc.get("isPaid"));
  doc.set("paidAt", doc.get("isPaid") ? new Date() : null);
  await doc.save();
  return doc;
};
