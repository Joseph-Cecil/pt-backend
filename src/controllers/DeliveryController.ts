import { Request, Response } from "express";
import mongoose from "mongoose";
import "../middleware/auth";
import Order from "../models/order";
import User from "../models/user";
import Payout from "../models/payout";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import { safeCaseInsensitiveRegex } from "../utils/regex";
import { getMondaySundayRange, isAssignedTo } from "../utils/jobGuards";
import { isTerminalOrderStatus, TERMINAL_ORDER_STATUSES } from "../utils/orderStatus";
import { STAFF_CUSTOMER_FIELDS } from "../utils/orderView";
import { FINISHED_JOB_MESSAGE, isLockedToRider, settledBetween } from "../utils/settled";
import { upsertRiderPayout, resolveRiderShareRates } from "../services/weeklyPayouts";
import {
  buildRiderInbox,
  listAvailableGasJobs,
  listAvailableShopJobs,
  listAvailableStaticJobs,
  listAvailableWellnessJobs,
} from "../services/riderInbox";
import { redactWellnessForList } from "../services/wellnessDiscretion";
import { notifyUser } from "../utils/push";

export const getMyAssignedOrders = async (req: Request, res: Response) => {
  try {
    const orders = await Order.find({ deliveryPersonnel: req.userId })
      .populate("restaurant")
      .populate("user", STAFF_CUSTOMER_FIELDS);
    return res.json(orders);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const getInbox = async (req: Request, res: Response) => {
  try {
    const jobs = await buildRiderInbox(req.userId);
    return res.json({ jobs });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to load inbox" });
  }
};

export const getAvailableJobs = async (req: Request, res: Response) => {
  try {
    const me = await User.findById(req.userId).select("isOnline role");
    // Superadmin may use the rider dashboard too, so they can pick up a job
    // themselves when no rider is around (routes already authorize both).
    if (!me || !["delivery", "superadmin"].includes(me.role)) {
      return res.status(403).json({ message: "Riders only" });
    }
    if (!me.get("isOnline")) {
      return res.json({ online: false, shop: [], static: [], gas: [], wellness: [] });
    }

    const [shop, staticJobs, gas, wellness] = await Promise.all([
      listAvailableShopJobs(),
      listAvailableStaticJobs(),
      listAvailableGasJobs(),
      listAvailableWellnessJobs(),
    ]);

    return res.json({
      online: true,
      shop,
      static: staticJobs,
      gas,
      wellness,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to load available jobs" });
  }
};

export const setOnline = async (req: Request, res: Response) => {
  try {
    const online = Boolean(req.body.online);
    const user = await User.findOneAndUpdate(
      { _id: req.userId, role: { $in: ["delivery", "superadmin"] } },
      { $set: { isOnline: online } },
      { new: true }
    ).select("_id name isOnline onboardingStatus zone");
    if (!user) return res.status(404).json({ message: "Rider not found" });
    return res.json({ isOnline: user.get("isOnline"), rider: user });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to update online status" });
  }
};

export const getRiderMe = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.userId).select(
      "name phoneNumber areaName zone isOnline onboardingStatus documents guarantor firstWeekGuarantee role isBinCollector"
    );
    if (!user) return res.status(404).json({ message: "Not found" });
    return res.json(user);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const updateOnboarding = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || user.role !== "delivery") {
      return res.status(403).json({ message: "Riders only" });
    }

    const { zone, guarantor, documents, onboardingStatus } = req.body;

    if (typeof zone === "string") user.set("zone", zone.trim());
    if (guarantor && typeof guarantor === "object") {
      user.set("guarantor", {
        name: String(guarantor.name || ""),
        phone: String(guarantor.phone || ""),
        relationship: String(guarantor.relationship || ""),
      });
    }
    if (documents && typeof documents === "object") {
      const current = (user.get("documents") as any) || {};
      const next = { ...current };
      for (const key of ["ghanaCard", "licence", "photoWithBike"] as const) {
        if (documents[key]?.url) {
          next[key] = {
            url: String(documents[key].url),
            verifiedAt: current[key]?.verifiedAt || null,
          };
        }
      }
      user.set("documents", next);
    }

    // Riders may move applied → documents_pending only; admin sets approved/active.
    const allowedSelf = ["applied", "documents_pending"];
    if (typeof onboardingStatus === "string" && allowedSelf.includes(onboardingStatus)) {
      user.set("onboardingStatus", onboardingStatus);
    } else if (!user.get("onboardingStatus")) {
      user.set("onboardingStatus", "documents_pending");
    }

    await user.save();
    return res.json(user);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to save onboarding" });
  }
};

export const claimServiceOrder = async (req: Request, res: Response) => {
  try {
    const { type, orderId } = req.params;
    const me = req.userId;
    if (!["gas", "wellness"].includes(type)) {
      return res.status(400).json({ message: "type must be gas or wellness" });
    }
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const Model = type === "gas" ? GasOrder : WellnessOrder;
    const existing = await Model.findById(orderId);
    if (!existing) return res.status(404).json({ message: "Not found" });

    if (isAssignedTo((existing as any).deliveryPersonnel, me)) {
      const payload =
        type === "wellness"
          ? redactWellnessForList((existing as any).toObject())
          : existing;
      return res.json(payload);
    }

    const claimed = await Model.findOneAndUpdate(
      {
        _id: orderId,
        // A finished job can't be picked up for its pay.
        status: { $nin: ["delivered", "cancelled"] },
        $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
      },
      { $set: { deliveryPersonnel: me } },
      { new: true }
    );

    if (!claimed) {
      return res.status(409).json({ message: "Already assigned" });
    }

    return res.json(
      type === "wellness" ? redactWellnessForList((claimed as any).toObject()) : claimed
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to claim" });
  }
};

export const updateServiceOrderAsRider = async (req: Request, res: Response) => {
  try {
    const { type, orderId } = req.params;
    const { status, note } = req.body as { status?: string; note?: string };
    if (!["gas", "wellness"].includes(type)) {
      return res.status(400).json({ message: "type must be gas or wellness" });
    }
    const Model = type === "gas" ? GasOrder : WellnessOrder;
    const gasStatuses = ["pending", "processing", "enroute", "delivered", "cancelled"];
    const wellnessStatuses = [
      "pending",
      "processing",
      "packaging",
      "dispatched",
      "delivered",
      "cancelled",
    ];
    const allowed = type === "gas" ? gasStatuses : wellnessStatuses;
    if (!status || !allowed.includes(status)) {
      return res.status(400).json({ message: `Invalid status` });
    }

    const order = await Model.findById(orderId);
    if (!order) return res.status(404).json({ message: "Not found" });
    if (!isAssignedTo((order as any).deliveryPersonnel, req.userId)) {
      return res.status(403).json({ message: "Not your job" });
    }

    (order as any).status = status;
    (order as any).statusHistory = [
      ...((order as any).statusHistory || []),
      { status, changedAt: new Date(), note: note || undefined },
    ];
    await order.save();

    if (type === "gas" && status === "delivered" && (order as any).user) {
      const customer = await User.findById((order as any).user);
      if (customer) {
        notifyUser(customer, {
          title: "Gas delivered",
          body: `Your gas ${(order as any).trackingId} has arrived. Ask the rider for the plant receipt before they leave.`,
          orderId: orderId,
          type: "gas",
          data: {
            trackingId: (order as any).trackingId,
            status,
            askForReceipt: true,
          },
        }).catch((e) => console.error("Failed to notify gas receipt reminder", e));
      }
    }

    return res.json(
      type === "wellness" ? redactWellnessForList((order as any).toObject()) : order
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to update" });
  }
};

export const assignOrderToSelf = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const me = req.userId as string;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const existing = await Order.findById(orderId);
    if (!existing) return res.sendStatus(404);

    if (isAssignedTo(existing.deliveryPersonnel, me)) {
      return res.json(existing);
    }

    if (isTerminalOrderStatus(existing.status)) {
      return res.status(409).json({ message: "This order is already finished" });
    }

    const claimed = await Order.findOneAndUpdate(
      {
        _id: orderId,
        status: { $nin: [...TERMINAL_ORDER_STATUSES] },
        $or: [
          { deliveryPersonnel: null },
          { deliveryPersonnel: { $exists: false } },
          // Still waiting on custom-item prices: any rider may claim the
          // order to unblock it (the assignment transfers atomically).
          { awaitingPriceConfirmation: true },
        ],
      },
      { $set: { deliveryPersonnel: me } },
      { new: true }
    );

    if (!claimed) {
      return res.status(409).json({ message: "Order already assigned" });
    }
    return res.json(claimed);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const reassignOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { deliveryPersonnelId } = req.body as { deliveryPersonnelId: string };
    const order = await Order.findById(orderId);
    if (!order) return res.sendStatus(404);
    if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
    const personnel = await User.findOne({ _id: deliveryPersonnelId, role: "delivery" });
    if (!personnel) return res.status(400).json({ message: "Invalid delivery personnel" });
    order.deliveryPersonnel = personnel._id as any;
    await order.save();
    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const listDeliveryPersonnel = async (req: Request, res: Response) => {
  try {
    const { areaName } = req.query as { areaName?: string };
    const query: any = { role: "delivery" };
    if (areaName) {
      query.areaName = safeCaseInsensitiveRegex(areaName);
    }
    const deliveryUsers = await User.find(query).select("_id name areaName isOnline zone");
    return res.json(deliveryUsers);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const getMyWeeklyPayout = async (req: Request, res: Response) => {
  try {
    const userId = req.userId as string;
    const { start, end } = getMondaySundayRange();
    const payout = await upsertRiderPayout(new mongoose.Types.ObjectId(userId), start, end);

    return res.json({
      weekStart: start,
      weekEnd: end,
      payout: {
        id: payout._id,
        amountDue: (payout as any).amountDue,
        isPaid: payout.isPaid,
        paidAt: payout.paidAt,
        breakdown: payout.breakdown,
      },
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to calculate weekly payout" });
  }
};

export const getMyPayoutHistory = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const payouts = await Payout.find({
      deliveryPersonnel: userId,
    }).sort({ weekStart: -1 });

    return res.json(payouts);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch payout history" });
  }
};

/** Today's earnings + week analytics for the rider app home. */
export const getTodayEarnings = async (req: Request, res: Response) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const { start: weekStart, end: weekEnd } = getMondaySundayRange();
    const riderOid = new mongoose.Types.ObjectId(req.userId);
    const payout = await upsertRiderPayout(riderOid, weekStart, weekEnd);
  const rates = await resolveRiderShareRates();
  const share = rates.deliverySharePct;

  // Today estimate must mirror weeklyPayouts: every line's fee share + tips +
  // MoMo fee share (previously only shop counted — static/gas/wellness trips
  // showed ₵0). Fallbacks match payout aggregates.
  const matchToday = { deliveryPersonnel: riderOid, ...settledBetween(start, end) };
  const feeAgg = (totalFees: unknown) => ({
    $group: { _id: null, count: { $sum: 1 }, totalFees },
  });
  const [todayShop] = await Order.aggregate([
      { $match: { ...matchToday, status: { $in: ["paid", "delivered"] } } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalFees: { $sum: { $ifNull: ["$deliveryFee", rates.perOrderBaseFee] } },
          totalTips: { $sum: { $ifNull: ["$tipGhs", 0] } },
        },
      },
    ]);
  const [todayStaticAgg] = await StaticOrder.aggregate([
    { $match: { ...matchToday, status: { $in: ["paid", "delivered"] } } },
    feeAgg({ $sum: { $ifNull: ["$quote.deliveryFeeGhs", rates.perOrderBaseFee] } }),
  ]);
  const [todayGasAgg] = await GasOrder.aggregate([
    { $match: { ...matchToday, status: "delivered" } },
    feeAgg({ $sum: { $ifNull: ["$deliveryFee", 10] } }),
  ]);
  const [todayWellnessAgg] = await WellnessOrder.aggregate([
    { $match: { ...matchToday, status: "delivered" } },
    feeAgg({ $sum: { $ifNull: ["$deliveryFee", 15] } }),
  ]);
  const [todayMomoAgg] = await MobileMoneyRequest.aggregate([
    { $match: { ...matchToday, status: "completed" } },
    feeAgg({ $sum: { $ifNull: ["$fee", 0] } }),
  ]);

  const todayStatic = todayStaticAgg?.count || 0;
  const todayGas = todayGasAgg?.count || 0;
  const todayWellness = todayWellnessAgg?.count || 0;
  const todayMomo = todayMomoAgg?.count || 0;

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const tipsGhs = round2(todayShop?.totalTips || 0);
  const shopShareGhs = round2((todayShop?.totalFees || 0) * share);
  const staticShareGhs = round2((todayStaticAgg?.totalFees || 0) * share);
  const gasShareGhs = round2((todayGasAgg?.totalFees || 0) * share);
  const wellnessShareGhs = round2((todayWellnessAgg?.totalFees || 0) * share);
  const momoShareGhs = round2((todayMomoAgg?.totalFees || 0) * rates.mmSharePct);
  const deliveryShareGhs = round2(
    shopShareGhs + staticShareGhs + gasShareGhs + wellnessShareGhs
  );
  const todayEstimate = round2(deliveryShareGhs + momoShareGhs + tipsGhs);
  const todayTrips =
    (todayShop?.count || 0) + todayStatic + todayGas + todayWellness + todayMomo;

    const bd = (payout as any).breakdown || {};
    const weekTrips =
      Number(bd.shopOrders?.count || bd.ordersCount || 0) +
      Number(bd.staticOrders?.count || 0) +
      Number(bd.gasOrders?.count || 0) +
      Number(bd.wellnessOrders?.count || 0) +
      Number(bd.mobileMoneyTransactions?.count || 0);

    return res.json({
      todayEstimateGhs: todayEstimate,
      todayShopDeliveries: todayShop?.count || 0,
      todayTrips,
      todayTipsGhs: tipsGhs,
      todayDeliveryShareGhs: deliveryShareGhs,
      todayMomoShareGhs: momoShareGhs,
      todayByLine: {
        shop: todayShop?.count || 0,
        static: todayStatic,
        gas: todayGas,
        wellness: todayWellness,
        momo: todayMomo,
      },
      todayByLineEarnings: {
        shop: round2(shopShareGhs + tipsGhs),
        static: staticShareGhs,
        gas: gasShareGhs,
        wellness: wellnessShareGhs,
        momo: momoShareGhs,
      },
      weekAmountDue: (payout as any).amountDue,
      weekIsPaid: payout.isPaid,
      weekTrips,
      weekStart,
      weekEnd,
      weekBreakdown: {
        shop: {
          count: Number(bd.shopOrders?.count || bd.ordersCount || 0),
          earningsGhs: Number(bd.shopOrders?.earnings || bd.deliveryFeeShare || 0),
        },
        static: {
          count: Number(bd.staticOrders?.count || 0),
          earningsGhs: Number(bd.staticOrders?.earnings || bd.staticFeeShare || 0),
        },
        gas: {
          count: Number(bd.gasOrders?.count || 0),
          earningsGhs: Number(bd.gasOrders?.earnings || bd.gasFeeShare || 0),
        },
        wellness: {
          count: Number(bd.wellnessOrders?.count || 0),
          earningsGhs: Number(bd.wellnessOrders?.earnings || bd.wellnessFeeShare || 0),
        },
        momo: {
          count: Number(bd.mobileMoneyTransactions?.count || 0),
          earningsGhs: Number(bd.mobileMoneyTransactions?.earnings || bd.mmFeeShare || 0),
        },
      },
      riderSharePct: share,
      mmSharePct: rates.mmSharePct,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export default {
  getMyAssignedOrders,
  getInbox,
  getAvailableJobs,
  setOnline,
  getRiderMe,
  updateOnboarding,
  claimServiceOrder,
  updateServiceOrderAsRider,
  assignOrderToSelf,
  reassignOrder,
  listDeliveryPersonnel,
  getMyWeeklyPayout,
  getMyPayoutHistory,
  getTodayEarnings,
};
