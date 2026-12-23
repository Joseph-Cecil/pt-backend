import Order from "../models/order";
import Restaurant from "../models/restaurant";
import { Request, Response } from "express";
import User from "../models/user";
import Settings from "../models/settings";
import Payout from "../models/payout";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import mongoose from "mongoose";
import { logAdminAction } from "../utils/audit";
import {
  blockedUntilPriced,
  canAdminTransition,
  isValidStatus,
  PRICES_UNCONFIRMED_MESSAGE,
} from "../utils/orderStatus";
import { PAYOUT_CONFIG } from "../config/payoutConfig";
import { settingsError } from "../services/settingsLimits";
import { grantLoyaltyOnDelivered, stampJobTime } from "../services/orderLifecycle";
import { sendStatusUpdateNotifications } from "../utils/orderNotifications";
import { getMondaySundayRange } from "../utils/jobGuards";
import { listPersonnelWithWorkInWeek, upsertRiderPayout } from "../services/weeklyPayouts";

const getOrder = async (req: Request, res: Response) => {
    try {
        const orderId = req.params.orderId;

        const order = await Order.findById(orderId);

        if(!order) {
            return res.status(404).json({message:"Order not found"})
        }

        res.json(order)
    } catch (error) {
        console.log(error);
        res.status(500).json({message: "something went wrong"});
    }
}

const getAllOrders = async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit as string) || 50));

    // Metrics are computed across ALL orders, not just the page, so the
    // dashboard totals stay correct while the payload stays bounded.
    // This previously ran a Restaurant.findById inside a loop over every order
    // in the collection — one round trip per order on a single request.
    const [metricsDoc] = await Order.aggregate([
      {
        $lookup: {
          from: "restaurants",
          localField: "restaurant",
          foreignField: "_id",
          as: "restaurantDoc",
        },
      },
      { $unwind: { path: "$restaurantDoc", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: null,
          totalCollected: { $sum: { $ifNull: ["$paidAmount", 0] } },
          // Outstanding across every order, measured against the grand total.
          // Computing this client-side would only ever see the current page.
          totalOutstanding: {
            $sum: {
              $max: [
                0,
                {
                  $subtract: [
                    {
                      $cond: [
                        { $gt: [{ $ifNull: ["$grandTotal", 0] }, 0] },
                        "$grandTotal",
                        {
                          $add: [
                            { $ifNull: ["$totalAmount", 0] },
                            { $ifNull: ["$deliveryFee", 0] },
                            { $ifNull: ["$serviceFee", 0] },
                          ],
                        },
                      ],
                    },
                    { $ifNull: ["$paidAmount", 0] },
                  ],
                },
              ],
            },
          },
          // Shop owners earn the items subtotal; the delivery fee is not theirs.
          shopOwnerEarnings: {
            $push: {
              $cond: [
                { $and: ["$restaurantDoc.user", { $gt: [{ $ifNull: ["$paidAmount", 0] }, 0] }] },
                { k: { $toString: "$restaurantDoc.user" }, v: { $ifNull: ["$totalAmount", 0] } },
                "$$REMOVE",
              ],
            },
          },
          deliveryEarnings: {
            $push: {
              $cond: [
                "$deliveryPersonnel",
                { k: { $toString: "$deliveryPersonnel" }, v: { $ifNull: ["$paidAmount", 0] } },
                "$$REMOVE",
              ],
            },
          },
        },
      },
    ]);

    // $push gives one entry per order; fold duplicates into a per-user total.
    const foldByKey = (entries: { k: string; v: number }[] = []) =>
      entries.reduce<Record<string, number>>((acc, { k, v }) => {
        acc[k] = (acc[k] || 0) + v;
        return acc;
      }, {});

    const [orders, total] = await Promise.all([
      Order.find()
        .populate("restaurant")
        .populate("user")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Order.countDocuments(),
    ]);

    res.json({
      orders,
      pagination: { total, page, pages: Math.ceil(total / limit), limit },
      metrics: {
        totalCollected: metricsDoc?.totalCollected ?? 0,
        totalOutstanding: metricsDoc?.totalOutstanding ?? 0,
        shopOwnerEarnings: foldByKey(metricsDoc?.shopOwnerEarnings),
        deliveryEarnings: foldByKey(metricsDoc?.deliveryEarnings),
      },
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Something went wrong" });
  }
};

const adminUpdateOrderStatus = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    if (!isValidStatus(status)) {
      return res.status(400).json({ message: `Invalid status value: ${status}` });
    }
    if (status === "cancelled") {
      return res.status(400).json({ message: "Use the cancel endpoint to cancel an order" });
    }

    const order = await Order.findById(orderId).populate("restaurant").populate("user");
    if (!order) {
      return res.status(404).json({ message: "order not found" });
    }

    const previousStatus = order.status || "pending";
    if (!canAdminTransition(previousStatus, status)) {
      return res.status(400).json({
        message: `Cannot move order from "${previousStatus}" to "${status}"`,
      });
    }
    if (blockedUntilPriced(order.get("awaitingPriceConfirmation"), status)) {
      return res.status(400).json({ message: PRICES_UNCONFIRMED_MESSAGE });
    }

    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status,
      timestamp: new Date(),
      updatedBy: req.userId as any,
      updatedByRole: "superadmin",
      note: `Status updated from ${previousStatus} to ${status}`,
    } as any);
    order.status = status as any;
    stampJobTime(order, status);
    if (status === "readyForPickup") {
      order.set("shopConfirmed", true);
      order.set("shopConfirmedAt", new Date());
    }
    if (status === "rejected") {
      order.set("rejection", { rejectedAt: new Date(), reason: "Rejected by admin" });
    }
    if (status === "paid" && typeof order.grandTotal === "number" && order.paidAmount == null) {
      order.paidAmount = order.grandTotal;
    }
    await order.save();
    if (status === "delivered") {
      await grantLoyaltyOnDelivered(order.user);
    }

    sendStatusUpdateNotifications(order, previousStatus, "restaurant_order").catch((e) =>
      console.error("Failed to send status update notifications", e)
    );

    logAdminAction({
      actor: req.userId,
      action: "ORDER_STATUS_CHANGED",
      targetModel: "Order",
      targetId: orderId,
      metadata: { from: previousStatus, to: status },
      ip: req.ip,
    });

    res.status(200).json(order);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "unable to update order status" });
  }
};

const verifyRestaurant = async (req: Request, res: Response) => {
  try {
    const { restaurantId } = req.params;
    const { verified } = req.body as { verified: boolean };

    const restaurant = await Restaurant.findById(restaurantId).populate('user');
    if (!restaurant) {
      return res.status(404).json({ message: "Restaurant not found" });
    }

    const previousVerified = restaurant.verified;
    restaurant.verified = verified;
    await restaurant.save();

    if (verified && restaurant.user) {
      const owner = restaurant.user as any;
      const userId = owner._id;
      // Never demote staff (esp. superadmin) when verifying a shop they own.
      if (userId && owner.role === "customer") {
        await User.findByIdAndUpdate(userId, { role: "shop_owner" });
      }
    }

    logAdminAction({
      actor: req.userId,
      action: verified ? "RESTAURANT_VERIFIED" : "RESTAURANT_UNVERIFIED",
      targetModel: "Restaurant",
      targetId: restaurantId,
      metadata: { previousVerified },
      ip: req.ip,
    });

    res.json(restaurant);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "unable to verify restaurant" });
  }
};

const disableRestaurant = async (req: Request, res: Response) => {
  try {
    const { restaurantId } = req.params;
    const { disabled } = req.body as { disabled: boolean };
    const restaurant = await Restaurant.findByIdAndUpdate(restaurantId, { disabled }, { new: true });
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found" });

    logAdminAction({
      actor: req.userId,
      action: disabled ? "RESTAURANT_DISABLED" : "RESTAURANT_ENABLED",
      targetModel: "Restaurant",
      targetId: restaurantId,
      ip: req.ip,
    });

    res.json(restaurant);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "unable to disable restaurant" });
  }
};

const disableAllRestaurants = async (_req: Request, res: Response) => {
  try {
    await Restaurant.updateMany({}, { disabled: true });
    res.json({ message: "All restaurants disabled" });
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "unable to disable all restaurants" });
  }
};

export default { getAllOrders, adminUpdateOrderStatus, getOrder, verifyRestaurant, disableRestaurant, disableAllRestaurants };

// Settings handlers
// Settings handlers
export const getSettings = async (_req: Request, res: Response) => {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = await Settings.create({});
    }
    const { resolveCrossAreaFeesGhs } = await import("../utils/deliveryFees");
    const { LAUNCH_AREAS } = await import("../config/launchGeo");
    return res.json({
      ...settings.toObject(),
      crossAreaFeesGhs: await resolveCrossAreaFeesGhs(),
      launchAreas: LAUNCH_AREAS.map((a) => ({ slug: a.slug, name: a.name })),
    });
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to get settings" });
  }
};

export const updateSettings = async (req: Request, res: Response) => {
  try {
    const {
      deliveryFeePercentage,
      serviceFeePercentage,
      effectiveFrom,
      defaultDeliveryFee,
      defaultServiceFeePercent,
      mobileMoneyFeeSharePercentage,
      weeklyShopFeeGhs,
      gasDeliveryFeeGhs,
      wellnessDeliveryFeeGhs,
      staticDeliveryFeeGhs,
      staticShoppingFeeGhs,
      momoFeePct,
      momoFeeFloorGhs,
      momoFeeCapGhs,
      crossAreaFeesGhs,
      binPlatformFeePercentage,
      binBookingFeeGhs,
      handlerSharePercentage,
      referralFirstOrderDeliveryDiscountPct,
      gasCylinderPricesGhs,
    } = req.body as any;
    const invalid = settingsError(req.body ?? {});
    if (invalid) return res.status(400).json({ message: invalid });
    let settings = await Settings.findOne();
    if (!settings) settings = new Settings({});
    const before = settings.toObject();
    if (typeof deliveryFeePercentage === "number") settings.deliveryFeePercentage = deliveryFeePercentage;
    if (typeof serviceFeePercentage === "number") settings.serviceFeePercentage = serviceFeePercentage;
    if (typeof defaultDeliveryFee === "number") settings.defaultDeliveryFee = defaultDeliveryFee;
    if (typeof defaultServiceFeePercent === "number") settings.defaultServiceFeePercent = defaultServiceFeePercent;
    if (typeof mobileMoneyFeeSharePercentage === "number") settings.mobileMoneyFeeSharePercentage = mobileMoneyFeeSharePercentage;
    if (typeof weeklyShopFeeGhs === "number" && weeklyShopFeeGhs >= 0) {
      settings.set("weeklyShopFeeGhs", weeklyShopFeeGhs);
    }
    const moneyFields: Array<[string, unknown]> = [
      ["gasDeliveryFeeGhs", gasDeliveryFeeGhs],
      ["wellnessDeliveryFeeGhs", wellnessDeliveryFeeGhs],
      ["staticDeliveryFeeGhs", staticDeliveryFeeGhs],
      ["staticShoppingFeeGhs", staticShoppingFeeGhs],
      ["momoFeePct", momoFeePct],
      ["momoFeeFloorGhs", momoFeeFloorGhs],
      ["momoFeeCapGhs", momoFeeCapGhs],
    ];
    for (const [key, val] of moneyFields) {
      if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        settings.set(key, val);
      }
    }
    if (binBookingFeeGhs === null) {
      settings.set("binBookingFeeGhs", null);
    } else if (typeof binBookingFeeGhs === "number" && Number.isFinite(binBookingFeeGhs) && binBookingFeeGhs >= 0) {
      settings.set("binBookingFeeGhs", Math.round(binBookingFeeGhs * 100) / 100);
    }
    const pctFields: Array<[string, unknown]> = [
      ["binPlatformFeePercentage", binPlatformFeePercentage],
      ["handlerSharePercentage", handlerSharePercentage],
      ["referralFirstOrderDeliveryDiscountPct", referralFirstOrderDeliveryDiscountPct],
    ];
    for (const [key, val] of pctFields) {
      if (typeof val === "number" && Number.isFinite(val) && val >= 0 && val <= 100) {
        settings.set(key, val);
      }
    }
    if (crossAreaFeesGhs && typeof crossAreaFeesGhs === "object" && !Array.isArray(crossAreaFeesGhs)) {
      const { FEE_MIN_GHS, FEE_MAX_GHS } = await import("../utils/deliveryFees");
      const cleaned = new Map<string, number>();
      for (const [k, v] of Object.entries(crossAreaFeesGhs as Record<string, unknown>)) {
        if (typeof k !== "string" || !k.includes(":")) continue;
        const [from, to] = k.split(":");
        if (!from || !to || from === to) continue;
        const n = Number(v);
        if (!Number.isFinite(n) || n < FEE_MIN_GHS || n > FEE_MAX_GHS) continue;
        cleaned.set(k, Math.round(n * 100) / 100);
      }
      settings.set("crossAreaFeesGhs", cleaned);
    }
    if (Array.isArray(gasCylinderPricesGhs)) {
      const { normalizeGasCylinders } = await import("../services/serviceFees");
      const cleanedCylinders = normalizeGasCylinders(gasCylinderPricesGhs);
      if (cleanedCylinders.length === 0) {
        return res.status(400).json({ message: "Keep at least one valid cylinder size with a positive price" });
      }
      settings.set("gasCylinderPricesGhs", cleanedCylinders);
    }
    if (effectiveFrom) settings.effectiveFrom = new Date(effectiveFrom);
    await settings.save();
    if (typeof weeklyShopFeeGhs === "number" && weeklyShopFeeGhs !== (before as any).weeklyShopFeeGhs) {
      const { repriceCurrentWeekShopFees } = await import("../services/platformLedgers");
      await repriceCurrentWeekShopFees();
    }

    logAdminAction({
      actor: req.userId,
      action: "SETTINGS_UPDATED",
      metadata: { before, after: req.body },
      ip: req.ip,
    });

    const { resolveCrossAreaFeesGhs } = await import("../utils/deliveryFees");
    const json = settings.toObject();
    return res.json({
      ...json,
      crossAreaFeesGhs: await resolveCrossAreaFeesGhs(),
    });
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to update settings" });
  }
};

export const listPayouts = async (req: Request, res: Response) => {
  try {
    const { weekStart, weekEnd } = req.query as any;
    const current = getMondaySundayRange();
    const start = weekStart ? new Date(weekStart) : current.start;
    const end = weekEnd ? new Date(weekEnd) : current.end;

    const ids = await listPersonnelWithWorkInWeek(start, end);
    const results = [];
    for (const id of ids) {
      results.push(await upsertRiderPayout(new mongoose.Types.ObjectId(id), start, end));
    }

    // Settled weeks with no new work still belong on the sheet.
    const existing = await Payout.find({ weekStart: start }).populate("deliveryPersonnel");
    const personnelKey = (p: any) =>
      String(p.deliveryPersonnel?._id ?? p.deliveryPersonnel);
    const mergedMap = new Map(existing.map((p: any) => [personnelKey(p), p]));
    for (const r of results) mergedMap.set(personnelKey(r), r);

    return res.json({ weekStart: start, weekEnd: end, payouts: Array.from(mergedMap.values()) });
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to list payouts" });
  }
};

export const togglePayoutPaid = async (req: Request, res: Response) => {
  try {
    const { payoutId } = req.params as any;
    const payout = await Payout.findById(payoutId);
    if (!payout) return res.status(404).json({ message: "payout not found" });
    const wasPaid = payout.isPaid;
    payout.isPaid = !payout.isPaid;
    payout.paidAt = payout.isPaid ? new Date() : undefined;
    await payout.save();
    await payout.populate("deliveryPersonnel");

    logAdminAction({
      actor: req.userId,
      action: payout.isPaid ? "PAYOUT_MARKED_PAID" : "PAYOUT_MARKED_UNPAID",
      targetModel: "Payout",
      targetId: payoutId,
      metadata: {
        deliveryPersonnel: (payout.deliveryPersonnel as any)?._id?.toString(),
        amountDue: (payout as any).amountDue,
        wasPaid,
      },
      ip: req.ip,
    });

    return res.json(payout);
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to toggle payout" });
  }
};

// Aggregated analytics endpoint for superadmin
export const getAnalytics = async (_req: Request, res: Response) => {
  try {
    const settings = await Settings.findOne();
    const defaultDeliveryFee = settings?.defaultDeliveryFee ?? PAYOUT_CONFIG.PER_ORDER_BASE_FEE;
    const defaultServiceFeePercent = (settings?.defaultServiceFeePercent ?? 0) / 100;

    const now = new Date();
    const todayStart = new Date(now); todayStart.setHours(0,0,0,0);
    const weekStart = new Date(now); const day = weekStart.getDay(); const diffToMonday = (day === 0 ? -6 : 1) - day; weekStart.setDate(weekStart.getDate() + diffToMonday); weekStart.setHours(0,0,0,0);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const yearStart = new Date(now.getFullYear(), 0, 1);

    // Helper to compute delivery/service fees and paid vs total using defaults when missing
    const feesProjection = {
      $project: {
        deliveryFeeFinal: { $cond: [ { $gt: [ { $ifNull: ["$deliveryFee", 0] }, 0 ] }, { $ifNull: ["$deliveryFee", 0] }, defaultDeliveryFee ] },
        serviceFeeFinal: { $cond: [ { $gt: [ { $ifNull: ["$serviceFee", 0] }, 0 ] }, { $ifNull: ["$serviceFee", 0] }, { $multiply: [ { $ifNull: ["$paidAmount", "$totalAmount"] }, defaultServiceFeePercent ] } ] },
        paidAmountFinal: { $ifNull: ["$paidAmount", 0] },
        totalAmount: 1,
        status: 1,
        createdAt: 1,
        updatedAt: 1,
      }
    } as any;

    async function summarizeOrders(rangeStart: Date) {
      const pipe = [
        { $match: { updatedAt: { $gte: rangeStart } } },
        feesProjection,
        { $group: { _id: null, count: { $sum: 1 }, delivered: { $sum: { $cond: [ { $eq: ["$status", "delivered"] }, 1, 0 ] } }, totalRevenue: { $sum: "$totalAmount" }, paidRevenue: { $sum: "$paidAmountFinal" }, deliveryFees: { $sum: "$deliveryFeeFinal" }, serviceFees: { $sum: "$serviceFeeFinal" } } }
      ];
      const [doc] = await (Order as any).aggregate(pipe);
      return doc || { count: 0, delivered: 0, totalRevenue: 0, paidRevenue: 0, deliveryFees: 0, serviceFees: 0 };
    }

    async function summarizeOrdersAll() {
      const pipe = [ feesProjection, { $group: { _id: null, count: { $sum: 1 }, delivered: { $sum: { $cond: [ { $eq: ["$status", "delivered"] }, 1, 0 ] } }, totalRevenue: { $sum: "$totalAmount" }, paidRevenue: { $sum: "$paidAmountFinal" }, deliveryFees: { $sum: "$deliveryFeeFinal" }, serviceFees: { $sum: "$serviceFeeFinal" } } } ];
      const [doc] = await (Order as any).aggregate(pipe);
      return doc || { count: 0, delivered: 0, totalRevenue: 0, paidRevenue: 0, deliveryFees: 0, serviceFees: 0 };
    }

    const today = await summarizeOrders(todayStart);
    const week = await summarizeOrders(weekStart);
    const month = await summarizeOrders(monthStart);
    const year = await summarizeOrders(yearStart);
    const allTime = await summarizeOrdersAll();

    // Delivery personnel counts
    const deliveryCount = await User.countDocuments({ role: "delivery" });
    const shopCount = await Restaurant.countDocuments({ verified: true, disabled: { $ne: true } });

    // Mobile money analytics
    const mmPipe = (start: Date) => ([ { $match: { createdAt: { $gte: start } } }, { $group: { _id: null, count: { $sum: 1 }, totalAmount: { $sum: "$amount" }, totalFees: { $sum: "$fee" } } } ]);
    const [mmToday] = await MobileMoneyRequest.aggregate(mmPipe(todayStart));
    const [mmWeek] = await MobileMoneyRequest.aggregate(mmPipe(weekStart));
    const [mmMonth] = await MobileMoneyRequest.aggregate(mmPipe(monthStart));
    const [mmYear] = await MobileMoneyRequest.aggregate(mmPipe(yearStart));
    const [mmAll] = await MobileMoneyRequest.aggregate([{ $group: { _id: null, count: { $sum: 1 }, totalAmount: { $sum: "$amount" }, totalFees: { $sum: "$fee" } } }]);

    return res.json({
      orders: { today, week, month, year, allTime },
      mobileMoney: {
        today: mmToday || { count: 0, totalAmount: 0, totalFees: 0 },
        week: mmWeek || { count: 0, totalAmount: 0, totalFees: 0 },
        month: mmMonth || { count: 0, totalAmount: 0, totalFees: 0 },
        year: mmYear || { count: 0, totalAmount: 0, totalFees: 0 },
        allTime: mmAll || { count: 0, totalAmount: 0, totalFees: 0 }
      },
      counts: { deliveryPersonnel: deliveryCount, shops: shopCount }
    });
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to get analytics" });
  }
};

/** Screen 20 ink banner + by-line / by-area / hourly. */
export const getOverview = async (_req: Request, res: Response) => {
  try {
    const { buildAdminOverview } = await import("../services/adminOverview");
    return res.json(await buildAdminOverview());
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to get overview" });
  }
};

/** Platform P&L: fees, rider share, owner keep — week / month / year. */
export const getFinance = async (req: Request, res: Response) => {
  try {
    const { buildAdminFinance } = await import("../services/adminFinance");
    const periodRaw = String(req.query.period || "week").toLowerCase();
    const period =
      periodRaw === "month" || periodRaw === "year" || periodRaw === "week"
        ? periodRaw
        : "week";
    const offset = Number(req.query.offset);
    return res.json(
      await buildAdminFinance(period, Number.isFinite(offset) ? Math.trunc(offset) : 0)
    );
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to get finance" });
  }
};

const LEDGER_ACTIONS = {
  shopFee: { model: "ShopFeeCharge", paid: "SHOP_FEE_MARKED_PAID", unpaid: "SHOP_FEE_MARKED_UNPAID" },
  binFee: { model: "BinPlatformFee", paid: "BIN_FEE_MARKED_PAID", unpaid: "BIN_FEE_MARKED_UNPAID" },
  handlerPay: { model: "HandlerPayout", paid: "HANDLER_PAY_MARKED_PAID", unpaid: "HANDLER_PAY_MARKED_UNPAID" },
} as const;

const toggleLedger =
  (kind: keyof typeof LEDGER_ACTIONS) => async (req: Request, res: Response) => {
    try {
      const { toggleLedgerPaid } = await import("../services/platformLedgers");
      const doc = await toggleLedgerPaid(kind, String(req.params.id));
      if (!doc) return res.status(404).json({ message: "ledger row not found" });
      const meta = LEDGER_ACTIONS[kind];
      logAdminAction({
        actor: req.userId,
        action: doc.get("isPaid") ? meta.paid : meta.unpaid,
        targetModel: meta.model,
        targetId: String(req.params.id),
        metadata: { amount: doc.get("amountGhs") ?? doc.get("amountDue") },
        ip: req.ip,
      });
      return res.json(doc);
    } catch (e) {
      console.error(e);
      return res.status(500).json({ message: "unable to toggle ledger row" });
    }
  };

export const toggleShopFeePaid = toggleLedger("shopFee");
export const toggleBinFeePaid = toggleLedger("binFee");
export const toggleHandlerPayPaid = toggleLedger("handlerPay");

/** Explicitly charge shelf fees for a (past) week — finance only auto-charges the current week. */
export const chargeShopFeesWeek = async (req: Request, res: Response) => {
  try {
    const raw = req.body?.weekStart;
    const when = raw ? new Date(String(raw)) : new Date();
    if (Number.isNaN(when.getTime()) || when > new Date()) {
      return res.status(400).json({ message: "weekStart must be a past or current date" });
    }
    const { chargeShopFeesForWeek } = await import("../services/platformLedgers");
    const result = await chargeShopFeesForWeek(when);
    logAdminAction({
      actor: req.userId,
      action: "SHOP_FEES_CHARGED",
      targetModel: "ShopFeeCharge",
      metadata: result,
      ip: req.ip,
    });
    return res.json(result);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to charge shop fees" });
  }
};

export const listShopPayoutsAdmin = async (req: Request, res: Response) => {
  try {
    const { listAdminShopPayouts } = await import("../services/adminOverview");
    const weekFrom = req.query.weekStart ? new Date(String(req.query.weekStart)) : undefined;
    return res.json(await listAdminShopPayouts(weekFrom));
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to list shop payouts" });
  }
};

export const toggleShopPayoutPaid = async (req: Request, res: Response) => {
  try {
    const ShopPayout = (await import("../models/shopPayout")).default;
    const { payoutId } = req.params;
    const payout = await ShopPayout.findById(payoutId).populate("restaurant", "restaurantName");
    if (!payout) return res.status(404).json({ message: "payout not found" });
    const wasPaid = payout.isPaid;
    payout.isPaid = !payout.isPaid;
    payout.paidAt = payout.isPaid ? new Date() : undefined;
    if (req.body.momoRef) payout.momoRef = String(req.body.momoRef);
    await payout.save();

    logAdminAction({
      actor: req.userId,
      action: payout.isPaid ? "SHOP_PAYOUT_MARKED_PAID" : "SHOP_PAYOUT_MARKED_UNPAID",
      targetModel: "ShopPayout",
      targetId: payoutId,
      metadata: {
        restaurant: (payout.restaurant as any)?._id?.toString(),
        amountDue: payout.amountDue,
        wasPaid,
      },
      ip: req.ip,
    });

    return res.json(payout);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to toggle shop payout" });
  }
};

export const approveMondayPayouts = async (req: Request, res: Response) => {
  try {
    const current = getMondaySundayRange();
    const start = req.body.weekStart ? new Date(req.body.weekStart) : current.start;
    const riderIds = await listPersonnelWithWorkInWeek(start, current.end);
    let ridersMarked = 0;
    for (const id of riderIds) {
      const p = await upsertRiderPayout(new mongoose.Types.ObjectId(id), start, current.end);
      if (!p.isPaid) {
        p.isPaid = true;
        p.paidAt = new Date();
        await p.save();
        ridersMarked += 1;
      }
    }

    const { listAdminShopPayouts } = await import("../services/adminOverview");
    const { payouts: shopPayouts } = await listAdminShopPayouts(start);
    let shopsMarked = 0;
    for (const sp of shopPayouts) {
      if (!sp.isPaid && Number(sp.amountDue) > 0) {
        sp.isPaid = true;
        sp.paidAt = new Date();
        await sp.save();
        shopsMarked += 1;
      }
    }

    logAdminAction({
      actor: req.userId,
      action: "PAYOUTS_APPROVE_MONDAY",
      targetModel: "Payout",
      metadata: { weekStart: start, ridersMarked, shopsMarked },
      ip: req.ip,
    });

    return res.json({ weekStart: start, ridersMarked, shopsMarked });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to approve Monday payouts" });
  }
};

/** Screen 35 — product QA worklists. */
export const getProductsQa = async (_req: Request, res: Response) => {
  try {
    const Product = (await import("../models/product")).default;
    const Restaurant = (await import("../models/restaurant")).default;

    const products = await Product.find().lean();
    const missingPhotos = products.filter((p: any) => !p.imageUrl);
    const prices = products.map((p: any) => Number(p.price) || 0).filter((n) => n > 0);
    const median = prices.sort((a, b) => a - b)[Math.floor(prices.length / 2)] || 0;
    const oddPrices = products.filter((p: any) => {
      const price = Number(p.price) || 0;
      return price <= 0 || (median > 0 && (price > median * 5 || price < median * 0.15));
    });

    const shops = await Restaurant.find().select("restaurantName menuItems areaName").lean();
    const longSoldOut: any[] = [];
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    for (const s of shops) {
      for (const item of (s as any).menuItems || []) {
        if (item.soldOut) {
          const until = item.soldOutUntil ? new Date(item.soldOutUntil).getTime() : 0;
          const stale = !item.soldOutUntil || until < dayAgo;
          if (stale) {
            longSoldOut.push({
              shopId: s._id,
              shopName: (s as any).restaurantName,
              itemId: item._id,
              name: item.name,
              soldOutUntil: item.soldOutUntil || null,
            });
          }
        }
      }
    }

    return res.json({
      missingPhotos: missingPhotos.slice(0, 50),
      oddPrices: oddPrices.slice(0, 50),
      longSoldOut: longSoldOut.slice(0, 50),
      counts: {
        missingPhotos: missingPhotos.length,
        oddPrices: oddPrices.length,
        longSoldOut: longSoldOut.length,
      },
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to load product QA" });
  }
};

/** Screen 40 — rider applications awaiting approval. */
export const getRiderApplications = async (_req: Request, res: Response) => {
  try {
    const apps = await User.find({
      role: "delivery",
      onboardingStatus: { $in: ["applied", "documents_pending", "approved"] },
    })
      .select("name email phoneNumber zone areaName onboardingStatus documents guarantor createdAt isOnline")
      .sort({ createdAt: -1 });
    return res.json({ applications: apps });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to list applications" });
  }
};

export const patchRiderOnboardingStatus = async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { onboardingStatus } = req.body as { onboardingStatus: string };
    const allowed = ["documents_pending", "approved", "active", "suspended"];
    if (!allowed.includes(onboardingStatus)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const user = await User.findOneAndUpdate(
      { _id: userId, role: "delivery" },
      { $set: { onboardingStatus } },
      { new: true }
    ).select("name onboardingStatus zone");
    if (!user) return res.status(404).json({ message: "Rider not found" });

    logAdminAction({
      actor: req.userId,
      action: "RIDER_ONBOARDING_STATUS",
      targetModel: "User",
      targetId: userId,
      metadata: { onboardingStatus },
      ip: req.ip,
    });

    return res.json(user);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "unable to update rider" });
  }
};

