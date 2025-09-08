import { Request, Response } from "express";
import Order from "../models/order";
import User from "../models/user";
import Settings from "../models/settings";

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
    if (areaName) query.areaName = new RegExp(areaName, "i");
    const deliveryUsers = await User.find(query).select("_id name areaName");
    return res.json(deliveryUsers);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export default { getMyAssignedOrders, assignOrderToSelf, reassignOrder, listDeliveryPersonnel };


// Compute current week's payout for the logged-in delivery personnel
export const getMyWeeklyPayout = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId as string;
    const now = new Date();
    const start = new Date(now);
    const day = start.getDay();
    const diffToMonday = (day === 0 ? -6 : 1) - day; // Monday
    start.setDate(start.getDate() + diffToMonday);
    start.setHours(0,0,0,0);
    const end = new Date(start);
    end.setDate(end.getDate() + 5); // Saturday
    end.setHours(23,59,59,999);

    const settings = await Settings.findOne();
    const deliveryPct = (settings?.deliveryFeePercentage ?? 60) / 100;
    const servicePct = (settings?.serviceFeePercentage ?? 60) / 100;
    const defaultDeliveryFee = settings?.defaultDeliveryFee ?? 5;
    const defaultServiceFeePercent = (settings?.defaultServiceFeePercent ?? 0) / 100;
    const mmSharePct = (settings?.mobileMoneyFeeSharePercentage ?? 60) / 100;

    const pipeline: any[] = [
      { $match: { deliveryPersonnel: new (require('mongoose').Types.ObjectId)(userId), updatedAt: { $gte: start, $lte: end }, status: { $in: ["paid","delivered"] } } },
      { $project: {
          deliveryFeeFinal: { $cond: [ { $gt: [ { $ifNull: ["$deliveryFee", 0] }, 0 ] }, { $ifNull: ["$deliveryFee", 0] }, defaultDeliveryFee ] },
          serviceFeeFinal: { $cond: [ { $gt: [ { $ifNull: ["$serviceFee", 0] }, 0 ] }, { $ifNull: ["$serviceFee", 0] }, { $multiply: [ { $ifNull: ["$paidAmount", "$totalAmount"] }, defaultServiceFeePercent ] } ] },
        }
      },
      { $group: { _id: null, ordersCount: { $sum: 1 }, totalDeliveryFees: { $sum: "$deliveryFeeFinal" }, totalServiceFees: { $sum: "$serviceFeeFinal" } } }
    ];
    const [g] = await (Order as any).aggregate(pipeline);
    const deliveryShare = (g?.totalDeliveryFees || 0) * deliveryPct;
    const serviceShare = (g?.totalServiceFees || 0) * servicePct;

    // Include Mobile Money fee share in weekly payout
    const MobileMoneyRequest = require("../models/mobileMoneyRequest").default as any;
    const [mmAgg] = await MobileMoneyRequest.aggregate([
      { $match: { deliveryPersonnel: new (require('mongoose').Types.ObjectId)(userId), updatedAt: { $gte: start, $lte: end }, status: "completed" } },
      { $group: { _id: null, totalFees: { $sum: { $ifNull: ["$fee", 0] } } } }
    ]);
    const mmShare = (mmAgg?.totalFees || 0) * mmSharePct;

    // Include static orders in weekly payout
    const StaticOrder = require("../models/staticOrder").default as any;
    const [staticAgg] = await StaticOrder.aggregate([
      { $match: { deliveryPersonnel: new (require('mongoose').Types.ObjectId)(userId), updatedAt: { $gte: start, $lte: end }, status: { $in: ["paid","delivered"] } } },
      { $group: { _id: null, totalFees: { $sum: defaultDeliveryFee } } }
    ]);
    const staticShare = (staticAgg?.totalFees || 0) * deliveryPct;

    const amountDue = Math.round((deliveryShare + serviceShare + mmShare + staticShare) * 100) / 100;
    return res.json({ weekStart: start, weekEnd: end, payout: { amountDue, isPaid: false, breakdown: { ordersCount: g?.ordersCount || 0, deliveryFeeShare: Math.round(deliveryShare * 100)/100, serviceFeeShare: Math.round(serviceShare * 100)/100, mmFeeShare: Math.round(mmShare * 100)/100, staticFeeShare: Math.round(staticShare * 100)/100 } } });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed" });
  }
};
