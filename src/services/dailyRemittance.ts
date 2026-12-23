import mongoose from "mongoose";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import User from "../models/user";
import DailyRemittance from "../models/dailyRemittance";
import Payout from "../models/payout";
import { resolveRiderShareRates } from "./weeklyPayouts";
import { getMondaySundayRange } from "../utils/jobGuards";
import { settledBetween } from "../utils/settled";

/** Accra calendar day key (UTC+0, no DST). */
export const accraDateKey = (d = new Date()): string => {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const dayBoundsUtc = (dateKey: string) => {
  const start = new Date(`${dateKey}T00:00:00.000Z`);
  const end = new Date(`${dateKey}T23:59:59.999Z`);
  return { start, end };
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export type RemittanceCompute = {
  expectedCollectedGhs: number;
  expectedRemitGhs: number;
  /** Cash kept at EOD — always 0 under remit-all policy. */
  riderKeepGhs: number;
  /** Fee share + tips earned today; paid Monday, NOT kept in cash. */
  mondayDueGhs: number;
  tipsGhs: number;
  feeShareGhs: number;
  jobCount: number;
  breakdown: {
    shopCollectedGhs: number;
    shopCount: number;
    staticCollectedGhs: number;
    staticCount: number;
    gasCollectedGhs: number;
    gasCount: number;
    wellnessCollectedGhs: number;
    wellnessCount: number;
    momoFeeCollectedGhs: number;
    momoCount: number;
  };
};

/**
 * Cash from customers the rider should have collected that day.
 * REMIT-ALL policy: remit = collected (every cedi). Fee share + tips are
 * tracked as mondayDueGhs and paid via weeklyPayouts on Monday — the rider
 * must NOT also keep them in cash (that was the double-pay bug).
 * MoMo transfer principal stays on AgentFloat; MoMo service fees are remitted
 * here and the rider's mmSharePct pays on Monday.
 * Fee fallbacks mirror weeklyPayouts exactly (null fee → base fee; ₵0 loyalty
 * fee stays ₵0). Static shopping fee is 100% platform and is NOT part of the
 * rider's fee share.
 */
export const computeRiderDayExpected = async (
  riderId: string | mongoose.Types.ObjectId,
  dateKey: string
): Promise<RemittanceCompute> => {
  const { start, end } = dayBoundsUtc(dateKey);
  const riderOid = new mongoose.Types.ObjectId(String(riderId));
  const rates = await resolveRiderShareRates();
  const share = rates.deliverySharePct;

  const [shopOrders, staticOrders, gasOrders, wellnessOrders, momoRequests] =
    await Promise.all([
      Order.find({
        deliveryPersonnel: riderOid,
        status: { $in: ["paid", "delivered"] },
        ...settledBetween(start, end),
      }).select("paidAmount grandTotal totalAmount deliveryFee promoDiscountGhs tipGhs"),
      StaticOrder.find({
        deliveryPersonnel: riderOid,
        status: { $in: ["paid", "delivered"] },
        ...settledBetween(start, end),
      }).select("quote actualGoodsGhs"),
      GasOrder.find({
        deliveryPersonnel: riderOid,
        status: "delivered",
        ...settledBetween(start, end),
      }).select("deliveryFee promoDiscountGhs totalAmount"),
      WellnessOrder.find({
        deliveryPersonnel: riderOid,
        status: "delivered",
        ...settledBetween(start, end),
      }).select("deliveryFee promoDiscountGhs totalAmount"),
      MobileMoneyRequest.find({
        deliveryPersonnel: riderOid,
        status: "completed",
        ...settledBetween(start, end),
      }).select("fee"),
    ]);

  let shopCollected = 0;
  let shopFees = 0;
  let tips = 0;
  for (const o of shopOrders) {
    const cash =
      Number((o as any).paidAmount) ||
      Number((o as any).grandTotal) ||
      Number((o as any).totalAmount) ||
      0;
    shopCollected += cash;
    // Mirror weeklyPayouts $ifNull: missing fee → base fee; explicit 0 stays 0.
    shopFees +=
      (o as any).deliveryFee == null
        ? rates.perOrderBaseFee
        : Number((o as any).deliveryFee) || 0;
    // Cash collected is net of promo; rider share is on the full fee.
    shopFees += Number((o as any).promoDiscountGhs) || 0;
    tips += Number((o as any).tipGhs) || 0;
  }

  let staticCollected = 0;
  let staticFees = 0;
  for (const o of staticOrders) {
    const q = (o as any).quote || {};
    const goods =
      Number((o as any).actualGoodsGhs) || Number(q.goodsEstimateGhs) || 0;
    const shopFee = Number(q.shoppingFeeGhs) || 0;
    const delFee =
      q.deliveryFeeGhs == null
        ? rates.perOrderBaseFee
        : Number(q.deliveryFeeGhs) || 0;
    const total = Number(q.totalGhs) || goods + shopFee + delFee;
    staticCollected += total;
    // Delivery fee only — shopping fee is 100% platform (never rider share).
    staticFees += delFee;
  }

  let gasCollected = 0;
  let gasFees = 0;
  for (const o of gasOrders) {
    const fee =
      (o as any).deliveryFee == null ? 10 : Number((o as any).deliveryFee) || 0;
    const total = Number((o as any).totalAmount) || fee;
    gasCollected += total;
    gasFees += fee + (Number((o as any).promoDiscountGhs) || 0);
  }

  let wellnessCollected = 0;
  let wellnessFees = 0;
  for (const o of wellnessOrders) {
    const fee =
      (o as any).deliveryFee == null ? 15 : Number((o as any).deliveryFee) || 0;
    const total = Number((o as any).totalAmount) || fee;
    wellnessCollected += total;
    wellnessFees += fee + (Number((o as any).promoDiscountGhs) || 0);
  }

  let momoFees = 0;
  for (const r of momoRequests) {
    momoFees += Number((r as any).fee) || 0;
  }

  const collected =
    shopCollected + staticCollected + gasCollected + wellnessCollected + momoFees;
  const feeShare =
    (shopFees + staticFees + gasFees + wellnessFees) * share +
    momoFees * rates.mmSharePct;
  const mondayDue = feeShare + tips;

  return {
    expectedCollectedGhs: round2(collected),
    // Remit-all: hand over every cedi collected; Monday pays mondayDue.
    expectedRemitGhs: round2(collected),
    riderKeepGhs: 0,
    mondayDueGhs: round2(mondayDue),
    tipsGhs: round2(tips),
    feeShareGhs: round2(feeShare),
    jobCount:
      shopOrders.length +
      staticOrders.length +
      gasOrders.length +
      wellnessOrders.length +
      momoRequests.length,
    breakdown: {
      shopCollectedGhs: round2(shopCollected),
      shopCount: shopOrders.length,
      staticCollectedGhs: round2(staticCollected),
      staticCount: staticOrders.length,
      gasCollectedGhs: round2(gasCollected),
      gasCount: gasOrders.length,
      wellnessCollectedGhs: round2(wellnessCollected),
      wellnessCount: wellnessOrders.length,
      momoFeeCollectedGhs: round2(momoFees),
      momoCount: momoRequests.length,
    },
  };
};

/** Upsert open/submitted row with fresh expected numbers (does not wipe declare). */
export const syncRiderRemittance = async (
  riderId: string | mongoose.Types.ObjectId,
  dateKey: string
) => {
  const rider = await User.findById(riderId).select("handlerId role");
  if (!rider || rider.role !== "delivery") {
    throw new Error("Rider not found");
  }

  const computed = await computeRiderDayExpected(riderId, dateKey);
  const existing = await DailyRemittance.findOne({ riderId, dateKey });

  if (!existing) {
    return DailyRemittance.create({
      dateKey,
      riderId,
      handlerId: rider.handlerId || null,
      ...computed,
      status: "open",
      varianceGhs: 0,
    });
  }

  // Locked after admin clear — don't rewrite expected
  if (existing.status === "admin_cleared") {
    return existing;
  }

  existing.handlerId = rider.handlerId || existing.handlerId;
  existing.expectedCollectedGhs = computed.expectedCollectedGhs;
  existing.expectedRemitGhs = computed.expectedRemitGhs;
  existing.riderKeepGhs = computed.riderKeepGhs;
  existing.mondayDueGhs = computed.mondayDueGhs;
  existing.tipsGhs = computed.tipsGhs;
  existing.feeShareGhs = computed.feeShareGhs;
  existing.jobCount = computed.jobCount;
  existing.breakdown = computed.breakdown as any;

  if (existing.declaredRemitGhs != null) {
    existing.varianceGhs = round2(
      Number(existing.declaredRemitGhs) - Number(existing.expectedRemitGhs)
    );
  }

  await existing.save();
  return existing;
};

export const submitRiderRemittance = async (opts: {
  riderId: string;
  dateKey: string;
  declaredRemitGhs: number;
  note?: string;
}) => {
  const doc = await syncRiderRemittance(opts.riderId, opts.dateKey);
  if (["handler_confirmed", "admin_cleared"].includes(doc.status)) {
    throw new Error("Remittance already locked — ask handler/admin to reopen via dispute");
  }

  const declared = round2(Number(opts.declaredRemitGhs));
  if (!Number.isFinite(declared) || declared < 0) {
    throw new Error("declaredRemitGhs must be a non-negative number");
  }

  doc.declaredRemitGhs = declared;
  doc.varianceGhs = round2(declared - Number(doc.expectedRemitGhs));
  doc.note = String(opts.note || "").slice(0, 400);
  doc.status = "submitted";
  doc.submittedAt = new Date();
  doc.disputedAt = null;
  doc.disputeReason = "";
  await doc.save();
  return doc;
};

export const handlerConfirmRemittance = async (opts: {
  remittanceId: string;
  handlerId: string;
  confirm: boolean;
  disputeReason?: string;
}) => {
  const doc = await DailyRemittance.findById(opts.remittanceId);
  if (!doc) throw new Error("Remittance not found");
  if (String(doc.handlerId) !== String(opts.handlerId)) {
    throw new Error("Not your rider");
  }
  if (doc.status !== "submitted" && doc.status !== "disputed") {
    throw new Error(`Cannot act on status "${doc.status}"`);
  }

  if (opts.confirm) {
    doc.status = "handler_confirmed";
    doc.handlerConfirmedAt = new Date();
    doc.handlerConfirmedBy = opts.handlerId as any;
    doc.disputedAt = null;
    doc.disputeReason = "";
  } else {
    const reason = String(opts.disputeReason || "").trim();
    if (reason.length < 2) throw new Error("Give a short dispute reason");
    doc.status = "disputed";
    doc.disputedAt = new Date();
    doc.disputeReason = reason.slice(0, 400);
  }
  await doc.save();
  return doc;
};

export const adminClearRemittance = async (opts: {
  remittanceId: string;
  adminId: string;
}) => {
  const doc = await DailyRemittance.findById(opts.remittanceId);
  if (!doc) throw new Error("Remittance not found");
  if (!["handler_confirmed", "submitted", "disputed"].includes(doc.status)) {
    throw new Error(`Cannot clear status "${doc.status}"`);
  }
  doc.status = "admin_cleared";
  doc.adminClearedAt = new Date();
  doc.adminClearedBy = opts.adminId as any;
  await doc.save();
  return doc;
};

export const listRemittances = async (filter: {
  dateKey?: string;
  handlerId?: string;
  riderId?: string;
  status?: string;
  limit?: number;
}) => {
  const q: Record<string, unknown> = {};
  if (filter.dateKey) q.dateKey = filter.dateKey;
  if (filter.handlerId) q.handlerId = filter.handlerId;
  if (filter.riderId) q.riderId = filter.riderId;
  if (filter.status) q.status = filter.status;

  return DailyRemittance.find(q)
    .sort({ dateKey: -1, updatedAt: -1 })
    .limit(Math.min(filter.limit || 100, 200))
    .populate("riderId", "name phoneNumber areaName")
    .populate("handlerId", "name areaName")
    .lean();
};

/** Superadmin: handlers + riders + remittance day + week payout due. */
export const buildHandlerMoneyRollup = async (dateKey?: string) => {
  const day = dateKey || accraDateKey();
  const { start: weekStart, end: weekEnd } = getMondaySundayRange();

  const handlers = await User.find({ role: "handler" })
    .select("name email phoneNumber areaName")
    .lean();

  const allRiders = await User.find({ role: "delivery" })
    .select("name phoneNumber areaName handlerId")
    .lean();

  // Sync remittances for riders who completed jobs today
  await Promise.all(
    allRiders.map(async (rider) => {
      const computed = await computeRiderDayExpected(rider._id, day);
      if (computed.jobCount > 0 || (await DailyRemittance.exists({ riderId: rider._id, dateKey: day }))) {
        await syncRiderRemittance(rider._id, day).catch(() => undefined);
      }
    })
  );

  const remittances = await DailyRemittance.find({ dateKey: day })
    .populate("riderId", "name phoneNumber")
    .lean();

  const remByHandler = new Map<string, typeof remittances>();
  for (const r of remittances) {
    const hid = r.handlerId ? String(r.handlerId) : "";
    if (!hid) continue;
    if (!remByHandler.has(hid)) remByHandler.set(hid, []);
    remByHandler.get(hid)!.push(r);
  }

  const ridersByHandler = new Map<string, typeof allRiders>();
  const unassignedRiders: typeof allRiders = [];
  for (const rider of allRiders) {
    const hid = rider.handlerId ? String(rider.handlerId) : "";
    if (!hid) {
      unassignedRiders.push(rider);
      continue;
    }
    if (!ridersByHandler.has(hid)) ridersByHandler.set(hid, []);
    ridersByHandler.get(hid)!.push(rider);
  }

  const allRiderIds = allRiders.map((r) => r._id);
  const payouts = allRiderIds.length
    ? await Payout.find({
        deliveryPersonnel: { $in: allRiderIds },
        weekStart: { $gte: weekStart, $lte: weekEnd },
      }).lean()
    : [];
  const payoutByUser = new Map(
    payouts.map((p) => [String(p.deliveryPersonnel), p] as const)
  );

  const rows = handlers.map((h) => {
    const hid = String(h._id);
    const riders = ridersByHandler.get(hid) || [];
    const dayRows = remByHandler.get(hid) || [];

    let weekDue = 0;
    let anyPayout = false;
    let allPaid = true;
    for (const rider of riders) {
      const p = payoutByUser.get(String(rider._id));
      if (!p) {
        allPaid = false;
        continue;
      }
      anyPayout = true;
      weekDue += Number(p.amountDue || 0);
      if (!p.isPaid) allPaid = false;
    }

    const expectedRemit = dayRows.reduce(
      (s, r) => s + Number(r.expectedRemitGhs || 0),
      0
    );
    const declaredRemit = dayRows.reduce(
      (s, r) => s + (r.declaredRemitGhs != null ? Number(r.declaredRemitGhs) : 0),
      0
    );

    return {
      handler: h,
      riderCount: riders.length,
      dateKey: day,
      expectedRemitGhs: round2(expectedRemit),
      declaredRemitGhs: round2(declaredRemit),
      varianceGhs: round2(declaredRemit - expectedRemit),
      openVariances: dayRows.filter(
        (r) =>
          r.declaredRemitGhs != null &&
          Math.abs(Number(r.varianceGhs || 0)) >= 0.01 &&
          r.status !== "admin_cleared"
      ).length,
      pendingConfirm: dayRows.filter((r) => r.status === "submitted").length,
      disputed: dayRows.filter((r) => r.status === "disputed").length,
      weekDueGhs: round2(weekDue),
      weekPaid: anyPayout && allPaid,
      remittances: dayRows,
      riders,
    };
  });

  return {
    dateKey: day,
    weekStart,
    weekEnd,
    handlers: rows,
    remittances,
    unassignedRiders,
    summary: {
      handlers: rows.length,
      expectedRemitGhs: round2(
        rows.reduce((s, r) => s + r.expectedRemitGhs, 0)
      ),
      declaredRemitGhs: round2(
        rows.reduce((s, r) => s + r.declaredRemitGhs, 0)
      ),
      openVariances: rows.reduce((s, r) => s + r.openVariances, 0),
      disputed: rows.reduce((s, r) => s + r.disputed, 0),
      pendingConfirm: rows.reduce((s, r) => s + r.pendingConfirm, 0),
      weekDueGhs: round2(rows.reduce((s, r) => s + r.weekDueGhs, 0)),
    },
  };
};
