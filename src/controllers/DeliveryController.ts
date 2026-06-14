import { Request, Response } from "express";
import mongoose from "mongoose";
import Order from "../models/order";
import User from "../models/user";
import Settings from "../models/settings";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import DeliveryPayout from "../models/deliveryPayout";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

export const getMyAssignedOrders = async (req: Request, res: Response) => {
  try {
    const orders = await Order.find({ deliveryPersonnel: (req as any).userId })
      .populate("restaurant")
      .populate("user");
    return res.json(orders);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const assignOrderToSelf = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const order = await Order.findById(orderId);
    if (!order) return res.sendStatus(404);
    order.deliveryPersonnel = (req as any).userId as any;
    await order.save();
    return res.json(order);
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
      // Escape user input before use in regex to prevent ReDoS attacks
      const escaped = areaName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.areaName = new RegExp(escaped, "i");
    }
    const deliveryUsers = await User.find(query).select("_id name areaName");
    return res.json(deliveryUsers);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

// Helper function to get the current week's date range
const getCurrentWeekRange = () => {
  const now = new Date();
  const start = new Date(now);
  const day = start.getDay();
  const diffToMonday = (day === 0 ? -6 : 1) - day; // Monday
  start.setDate(start.getDate() + diffToMonday);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6); // Sunday (end of week)
  end.setHours(23, 59, 59, 999);
  return { start, end };
};

// Compute current week's payout for the logged-in delivery personnel
export const getMyWeeklyPayout = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId as string;
    const { start, end } = getCurrentWeekRange();

    // Fixed formula: 60% of 5 GHS per order + 60% of mobile money fee
    const { DELIVERY_SHARE_PCT: deliveryPct, PER_ORDER_BASE_FEE: perOrderBaseFee, MM_SHARE_PCT: mmSharePct } = PAYOUT_CONFIG;
    const ObjectId = mongoose.Types.ObjectId;

    // 1. Regular shop orders delivery fee earnings
    const pipeline = [
      { 
        $match: { 
          deliveryPersonnel: new ObjectId(userId), 
          updatedAt: { $gte: start, $lte: end }, 
          status: { $in: ["paid", "delivered"] } 
        }
      },
      { $group: { _id: null, ordersCount: { $sum: 1 } } }
    ];
    
    const [shopOrdersResult] = await Order.aggregate(pipeline);
    const shopOrdersDeliveryShare = (shopOrdersResult?.ordersCount || 0) * perOrderBaseFee * deliveryPct;

    // 2. Mobile Money fee earnings
    const [mobileMoneyResult] = await MobileMoneyRequest.aggregate([
      { 
        $match: { 
          deliveryPersonnel: new ObjectId(userId), 
          updatedAt: { $gte: start, $lte: end }, 
          status: "completed" 
        } 
      },
      { 
        $group: { 
          _id: null, 
          count: { $sum: 1 },
          totalFees: { $sum: { $ifNull: ["$fee", 0] } } 
        } 
      }
    ]);
    
    const mobileMoneyShare = (mobileMoneyResult?.totalFees || 0) * mmSharePct;

    // 3. Static orders delivery fee earnings
    const [staticOrdersResult] = await StaticOrder.aggregate([
      { 
        $match: { 
          deliveryPersonnel: new ObjectId(userId), 
          updatedAt: { $gte: start, $lte: end }, 
          status: { $in: ["paid", "delivered"] } 
        } 
      },
      { $group: { _id: null, count: { $sum: 1 } } }
    ]);
    
    const staticOrdersShare = (staticOrdersResult?.count || 0) * perOrderBaseFee * deliveryPct;

    // Calculate total payout (rounded to 2 decimal places)
    const weeklyAmount = Math.round((shopOrdersDeliveryShare + mobileMoneyShare + staticOrdersShare) * 100) / 100;
    
    // Get or create a payout record for this week
    let payout = await DeliveryPayout.findOne({
      deliveryPersonnel: userId,
      weekStart: start,
      weekEnd: end
    });
    
    if (!payout) {
      payout = await DeliveryPayout.create({
        deliveryPersonnel: userId,
        weekStart: start,
        weekEnd: end,
        amount: weeklyAmount,
        isPaid: false,
        breakdown: {
          shopOrders: {
            count: shopOrdersResult?.ordersCount || 0,
            earnings: Math.round(shopOrdersDeliveryShare * 100) / 100
          },
          mobileMoneyTransactions: {
            count: mobileMoneyResult?.count || 0,
            earnings: Math.round(mobileMoneyShare * 100) / 100
          },
          staticOrders: {
            count: staticOrdersResult?.count || 0,
            earnings: Math.round(staticOrdersShare * 100) / 100
          }
        }
      });
    } else {
      // Update the existing record with latest calculations
      payout.amount = weeklyAmount;
      payout.breakdown = {
        shopOrders: {
          count: shopOrdersResult?.ordersCount || 0,
          earnings: Math.round(shopOrdersDeliveryShare * 100) / 100
        },
        mobileMoneyTransactions: {
          count: mobileMoneyResult?.count || 0,
          earnings: Math.round(mobileMoneyShare * 100) / 100
        },
        staticOrders: {
          count: staticOrdersResult?.count || 0,
          earnings: Math.round(staticOrdersShare * 100) / 100
        }
      };
      await payout.save();
    }
    
    return res.json({ 
      weekStart: start, 
      weekEnd: end, 
      payout: {
        id: payout._id,
        amountDue: payout.amount,
        isPaid: payout.isPaid,
        breakdown: payout.breakdown
      }
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to calculate weekly payout" });
  }
};

// Get all my payout history
export const getMyPayoutHistory = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const payouts = await DeliveryPayout.find({ 
      deliveryPersonnel: userId 
    }).sort({ weekStart: -1 });
    
    return res.json(payouts);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch payout history" });
  }
};

// Admin endpoint to mark payouts as paid
export const markPayoutAsPaid = async (req: Request, res: Response) => {
  try {
    const { payoutId } = req.params;
    const payout = await DeliveryPayout.findById(payoutId);
    
    if (!payout) {
      return res.status(404).json({ message: "Payout not found" });
    }
    
    payout.isPaid = true;
    payout.paidAt = new Date();
    await payout.save();
    
    return res.json(payout);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to mark payout as paid" });
  }
};

export default { 
  getMyAssignedOrders, 
  assignOrderToSelf, 
  reassignOrder, 
  listDeliveryPersonnel,
  getMyWeeklyPayout,
  getMyPayoutHistory,
  markPayoutAsPaid
};