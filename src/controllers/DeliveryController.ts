import { Request, Response } from "express";
import Order from "../models/order";
import User from "../models/user";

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

