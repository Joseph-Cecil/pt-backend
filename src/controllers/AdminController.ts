import Order from "../models/order";
import Restaurant from "../models/restaurant";
import { Request, Response } from "express";
import User from "../models/user";
import Settings from "../models/settings";
import Payout from "../models/payout";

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
    const orders = await Order.find().populate("restaurant").populate("user");
    const totalCollected = orders.reduce((sum, o) => sum + (o.get("paidAmount") || 0), 0);

    // Earnings per role
    const shopOwnerEarnings: Record<string, number> = {};
    const deliveryEarnings: Record<string, number> = {};

    for (const o of orders as any[]) {
      // Shop owner: sum paidAmount for orders of their restaurant
      const restaurant = await Restaurant.findById(o.restaurant).select("user");
      const ownerId = restaurant?.user?.toString?.();
      if (ownerId) {
        shopOwnerEarnings[ownerId] = (shopOwnerEarnings[ownerId] || 0) + (o.paidAmount || 0);
      }
      // Delivery personnel: sum paidAmount for orders they delivered
      const deliveryId = o.deliveryPersonnel?.toString?.() || o.deliveryPersonnel?._id?.toString?.();
      if (deliveryId) {
        deliveryEarnings[deliveryId] = (deliveryEarnings[deliveryId] || 0) + (o.paidAmount || 0);
      }
    }

    res.json({ orders, metrics: { totalCollected, shopOwnerEarnings, deliveryEarnings } });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Something went wrong" });
  }
};

const adminUpdateOrderStatus = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "order not found" });
    }

    order.status = status;
    await order.save();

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
    
    // Find restaurant and populate the user field to get user information
    const restaurant = await Restaurant.findById(restaurantId).populate('user');
    
    if (!restaurant) {
      return res.status(404).json({ message: "Restaurant not found" });
    }
    
    // Update restaurant verification status
    restaurant.verified = verified;
    await restaurant.save();
    
    // If restaurant is being verified (not unverified) and has a user associated
    if (verified && restaurant.user) {
      // Get the user ID from the restaurant
      const userId = restaurant.user._id;
      
      if (userId) {
        // Update the user's role to shop_owner
        await User.findByIdAndUpdate(userId, { role: "shop_owner" });
        console.log(`User ${userId} role updated to shop_owner`);
      } else {
        console.log(`Restaurant ${restaurantId} has a user reference but no user ID`);
      }
    } else if (verified) {
      console.log(`Restaurant ${restaurantId} has no associated user`);
    }
    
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
export const getSettings = async (_req: Request, res: Response) => {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = await Settings.create({});
    }
    return res.json(settings);
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to get settings" });
  }
};

export const updateSettings = async (req: Request, res: Response) => {
  try {
    const { deliveryFeePercentage, serviceFeePercentage, effectiveFrom, defaultDeliveryFee, defaultServiceFeePercent, mobileMoneyFeeSharePercentage } = req.body as any;
    let settings = await Settings.findOne();
    if (!settings) settings = new Settings({});
    if (typeof deliveryFeePercentage === "number") settings.deliveryFeePercentage = deliveryFeePercentage;
    if (typeof serviceFeePercentage === "number") settings.serviceFeePercentage = serviceFeePercentage;
    if (typeof defaultDeliveryFee === "number") settings.defaultDeliveryFee = defaultDeliveryFee;
    if (typeof defaultServiceFeePercent === "number") settings.defaultServiceFeePercent = defaultServiceFeePercent;
    if (typeof mobileMoneyFeeSharePercentage === "number") settings.mobileMoneyFeeSharePercentage = mobileMoneyFeeSharePercentage;
    if (effectiveFrom) settings.effectiveFrom = new Date(effectiveFrom);
    await settings.save();
    return res.json(settings);
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "unable to update settings" });
  }
};

// Compute or fetch payouts for a given ISO week (Saturday end)
export const listPayouts = async (req: Request, res: Response) => {
  try {
    const { weekStart, weekEnd } = req.query as any;
    // Determine week range: default to current week Monday..Saturday 23:59
    const now = new Date();
    const start = weekStart ? new Date(weekStart) : (() => {
      const d = new Date(now);
      const day = d.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day; // Monday start
      d.setDate(d.getDate() + diffToMonday);
      d.setHours(0,0,0,0);
      return d;
    })();
    const end = weekEnd ? new Date(weekEnd) : (() => {
      const d = new Date(start);
      // Saturday end
      d.setDate(d.getDate() + 5);
      d.setHours(23,59,59,999);
      return d;
    })();

    // Get settings for percentages
    const settings = await Settings.findOne();
    const deliveryPct = (settings?.deliveryFeePercentage ?? 60) / 100;
    const servicePct = (settings?.serviceFeePercentage ?? 60) / 100;
    const defaultDeliveryFee = settings?.defaultDeliveryFee ?? 5;
    const defaultServiceFeePercent = (settings?.defaultServiceFeePercent ?? 0) / 100;
    const mmSharePct = (settings?.mobileMoneyFeeSharePercentage ?? 60) / 100;

    // Aggregate orders within range grouped by deliveryPersonnel
    const pipeline: any[] = [
      { $match: { updatedAt: { $gte: start, $lte: end }, status: { $in: ["paid","delivered"] } } },
      { $group: {
          _id: "$deliveryPersonnel",
          ordersCount: { $sum: 1 },
          totalDeliveryFees: { $sum: { $cond: [ { $gt: [ { $ifNull: ["$deliveryFee", 0] }, 0 ] }, { $ifNull: ["$deliveryFee", 0] }, defaultDeliveryFee ] } },
          totalServiceFees: { $sum: { $cond: [ { $gt: [ { $ifNull: ["$serviceFee", 0] }, 0 ] }, { $ifNull: ["$serviceFee", 0] }, { $multiply: [ { $ifNull: ["$paidAmount", "$totalAmount"] }, defaultServiceFeePercent ] } ] } }
        }
      },
    ];
    const grouped = await (Order as any).aggregate(pipeline);

    // Aggregate mobile money fees grouped by deliveryPersonnel
    const MobileMoneyRequest = require("../models/mobileMoneyRequest").default as any;
    const mmGrouped = await MobileMoneyRequest.aggregate([
      { $match: { updatedAt: { $gte: start, $lte: end }, status: "completed" } },
      { $group: { _id: "$deliveryPersonnel", totalMMFees: { $sum: { $ifNull: ["$fee", 0] } }, count: { $sum: 1 } } }
    ]);
    const mmMap = new Map<string, any>(mmGrouped.filter((g:any)=>g._id).map((g:any)=>[String(g._id), g]));

    // Aggregate static orders grouped by deliveryPersonnel
    const StaticOrder = require("../models/staticOrder").default as any;
    const staticGrouped = await StaticOrder.aggregate([
      { $match: { updatedAt: { $gte: start, $lte: end }, status: { $in: ["paid","delivered"] } } },
      { $group: { _id: "$deliveryPersonnel", staticOrdersCount: { $sum: 1 }, totalStaticDeliveryFees: { $sum: defaultDeliveryFee } } }
    ]);
    const staticMap = new Map<string, any>(staticGrouped.filter((g:any)=>g._id).map((g:any)=>[String(g._id), g]));

    // Upsert payouts per personnel for week
    const results: any[] = [];
    const processedPersonnel = new Set<string>();
    
    // Process regular orders
    for (const g of grouped) {
      if (!g._id) continue;
      processedPersonnel.add(String(g._id));
      const deliveryShare = (g.totalDeliveryFees || 0) * deliveryPct;
      const serviceShare = (g.totalServiceFees || 0) * servicePct;
      const mm = mmMap.get(String(g._id));
      const mmShare = ((mm?.totalMMFees || 0) * mmSharePct);
      const staticOrder = staticMap.get(String(g._id));
      const staticShare = ((staticOrder?.totalStaticDeliveryFees || 0) * deliveryPct);
      const amountDue = Math.round((deliveryShare + serviceShare + mmShare + staticShare) * 100) / 100;
      const payout = await Payout.findOneAndUpdate(
        { deliveryPersonnel: g._id, weekStart: start, weekEnd: end },
        {
          $setOnInsert: { currency: "GHS" },
          $set: {
            amountDue,
            breakdown: {
              ordersCount: g.ordersCount || 0,
              deliveryFeeShare: Math.round(deliveryShare * 100) / 100,
              serviceFeeShare: Math.round(serviceShare * 100) / 100,
              mmFeeShare: Math.round(mmShare * 100) / 100,
              staticFeeShare: Math.round(staticShare * 100) / 100,
            },
          },
        },
        { new: true, upsert: true }
      );
      await payout.populate("deliveryPersonnel");
      results.push(payout);
    }
    
    // Process static orders for personnel not in regular orders
    for (const staticOrderData of staticGrouped) {
      if (!staticOrderData._id || processedPersonnel.has(String(staticOrderData._id))) continue;
      const staticOrderShare = ((staticOrderData?.totalStaticDeliveryFees || 0) * deliveryPct);
      const mm = mmMap.get(String(staticOrderData._id));
      const mmShare = ((mm?.totalMMFees || 0) * mmSharePct);
      const amountDue = Math.round((staticOrderShare + mmShare) * 100) / 100;
      const payout = await Payout.findOneAndUpdate(
        { deliveryPersonnel: staticOrderData._id, weekStart: start, weekEnd: end },
        {
          $setOnInsert: { currency: "GHS" },
          $set: {
            amountDue,
            breakdown: {
              ordersCount: 0,
              deliveryFeeShare: 0,
              serviceFeeShare: 0,
              mmFeeShare: Math.round(mmShare * 100) / 100,
              staticFeeShare: Math.round(staticOrderShare * 100) / 100,
            },
          },
        },
        { new: true, upsert: true }
      );
      await payout.populate("deliveryPersonnel");
      results.push(payout);
    }

    // Also include any existing payouts in range (e.g., already paid) that may have no orders this week
    const existing = await Payout.find({ weekStart: start, weekEnd: end }).populate("deliveryPersonnel");
    const mergedMap = new Map(existing.map((p: any) => [p.deliveryPersonnel.toString(), p]));
    for (const r of results) mergedMap.set(r.deliveryPersonnel._id.toString(), r);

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
    payout.isPaid = !payout.isPaid;
    payout.paidAt = payout.isPaid ? new Date() : undefined;
    await payout.save();
    await payout.populate("deliveryPersonnel");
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
    const defaultDeliveryFee = settings?.defaultDeliveryFee ?? 5;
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
    const MobileMoneyRequest = require("../models/mobileMoneyRequest").default as any;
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

