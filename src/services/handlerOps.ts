import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import BinRequest from "../models/binRequest";
import User from "../models/user";

const mins = (a?: Date | null, b?: Date | null) => {
  if (!a || !b) return null;
  const m = (new Date(b).getTime() - new Date(a).getTime()) / 60000;
  return m > 0 && m < 24 * 60 ? m : null;
};

export type StageSplits = {
  sampleCount: number;
  avgWaitAtShopMin: number | null;
  avgOnRoadMin: number | null;
  avgFindingCustomerMin: number | null;
  avgHandoverMin: number | null;
  avgTotalMin: number | null;
};

/** Stage splits from the five Order timestamps — screen 50 core. */
export const computeStageSplits = (orders: any[]): StageSplits => {
  const waits: number[] = [];
  const roads: number[] = [];
  const findings: number[] = [];
  const handovers: number[] = [];
  const totals: number[] = [];

  for (const o of orders) {
    const w = mins(o.arrivedAtShopAt, o.pickedUpAt);
    const r = mins(o.pickedUpAt, o.arrivedAtCustomerAt);
    const f = mins(o.arrivedAtCustomerAt, o.deliveredAt);
    const h = mins(o.acceptedAt, o.arrivedAtShopAt);
    const t = mins(o.acceptedAt || o.arrivedAtShopAt, o.deliveredAt);
    if (w != null) waits.push(w);
    if (r != null) roads.push(r);
    if (f != null) findings.push(f);
    if (h != null) handovers.push(h);
    if (t != null) totals.push(t);
  }

  const avg = (arr: number[]) =>
    arr.length ? Math.round((arr.reduce((s, n) => s + n, 0) / arr.length) * 10) / 10 : null;

  return {
    sampleCount: orders.length,
    avgWaitAtShopMin: avg(waits),
    avgOnRoadMin: avg(roads),
    avgFindingCustomerMin: avg(findings),
    avgHandoverMin: avg(handovers),
    avgTotalMin: avg(totals),
  };
};

const LATE_MS = 25 * 60 * 1000;

/** Jobs that need a handler's eye — unassigned and ageing, or stuck mid-run. */
export const findLateAndUnassigned = async (riderIds: string[]) => {
  const cutoff = new Date(Date.now() - LATE_MS);

  const [unassignedShop, lateAssigned, unassignedStatic, unassignedGas, unassignedWellness, unassignedBin] =
    await Promise.all([
      Order.find({
        $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
        status: { $in: ["readyForPickup", "received", "preparing", "placed"] },
        updatedAt: { $lte: cutoff },
      })
        .populate("restaurant", "restaurantName areaName")
        .sort({ updatedAt: 1 })
        .limit(40),
      Order.find({
        deliveryPersonnel: { $in: riderIds },
        status: { $in: ["seen", "inProgress", "outForDelivery"] },
        updatedAt: { $lte: cutoff },
      })
        .populate("restaurant", "restaurantName areaName")
        .populate("deliveryPersonnel", "name phoneNumber isOnline")
        .sort({ updatedAt: 1 })
        .limit(40),
      StaticOrder.find({
        $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
        status: { $nin: ["delivered", "paid", "cancelled"] },
        updatedAt: { $lte: cutoff },
      })
        .sort({ updatedAt: 1 })
        .limit(20),
      GasOrder.find({
        $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
        status: { $in: ["pending", "processing"] },
        updatedAt: { $lte: cutoff },
      })
        .sort({ updatedAt: 1 })
        .limit(20),
      WellnessOrder.find({
        $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
        status: { $in: ["pending", "processing", "packaging"] },
        updatedAt: { $lte: cutoff },
      })
        .select("-items -notes -customRequest")
        .sort({ updatedAt: 1 })
        .limit(20),
      BinRequest.find({
        status: "pending",
        $and: [
          { $or: [{ collectorUser: null }, { collectorUser: { $exists: false } }] },
        ],
        updatedAt: { $lte: cutoff },
      })
        .sort({ updatedAt: 1 })
        .limit(20),
    ]);

  return {
    needsEye: {
      unassignedShop,
      lateAssigned,
      unassignedStatic,
      unassignedGas,
      unassignedWellness,
      unassignedBin,
    },
  };
};

export const zonePerformance = async (riderIds: string[], since: Date) => {
  const orders = await Order.find({
    deliveryPersonnel: { $in: riderIds },
    status: { $in: ["paid", "delivered"] },
    deliveredAt: { $gte: since },
  }).select("deliveryDetails.areaName deliveredAt acceptedAt");

  const byZone: Record<string, { count: number; totalMin: number }> = {};
  for (const o of orders) {
    const zone = (o as any).deliveryDetails?.areaName || "Unknown";
    const m = mins((o as any).acceptedAt, (o as any).deliveredAt);
    if (!byZone[zone]) byZone[zone] = { count: 0, totalMin: 0 };
    byZone[zone].count += 1;
    if (m != null) byZone[zone].totalMin += m;
  }

  return Object.entries(byZone)
    .map(([zone, v]) => ({
      zone,
      delivered: v.count,
      avgMinutes: v.count ? Math.round((v.totalMin / v.count) * 10) / 10 : null,
    }))
    .sort((a, b) => b.delivered - a.delivered);
};

export const listHandlerRiders = async (handlerId?: string | null) => {
  const filter: Record<string, unknown> = { role: "delivery" };
  if (handlerId) filter.handlerId = handlerId;
  return User.find(filter)
    .select("_id name email phoneNumber areaName zone isOnline onboardingStatus createdAt handlerId")
    .sort({ name: 1 });
};
