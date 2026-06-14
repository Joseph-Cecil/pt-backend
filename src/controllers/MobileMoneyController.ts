import { Request, Response } from "express";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import User from "../models/user";
import { sendNewMomoRequestNotifications, sendStatusUpdateNotifications } from "../utils/orderNotifications";

async function autoAssignDelivery(areaName?: string) {
  const query: any = { role: "delivery" };
  if (areaName) {
    query.areaName = areaName;
  }
  let delivery = await User.findOne(query);
  if (!delivery) {
    const deliveries = await User.find({ role: "delivery" });
    if (deliveries.length > 0) {
      delivery = deliveries[Math.floor(Math.random() * deliveries.length)];
    }
  }
  return delivery?._id;
}

export const createRequest = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const user = await User.findById(userId);
    if (!user) return res.sendStatus(404);

    const { type, network, amount, notes, phoneNumber, customerName, streetName, houseNumber, areaName } = req.body;
    if (!type || !network || !amount || !phoneNumber || !customerName) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const fee = Math.min(20, Math.max(1, Math.round(amount * 0.030 * 100) / 100));
    const deliveryPersonnel = await autoAssignDelivery(user.areaName || undefined);

    const mm = await MobileMoneyRequest.create({
      user: user._id,
      type,
      network,
      amount,
      fee,
      customerName,
      phoneNumber,
      areaName: areaName || user.areaName,
      streetName: streetName || user.streetName,
      houseNumber: houseNumber || user.houseNumber,
      notes,
      status: deliveryPersonnel ? "assigned" : "pending",
      deliveryPersonnel
    });

    sendNewMomoRequestNotifications(mm).catch((e) =>
      console.error("❌ Failed to send mobile money request notifications", e)
    );

    return res.status(201).json(mm);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to create request" });
  }
};

export const trackByPhone = async (req: Request, res: Response) => {
  try {
    const { phone } = req.params as any;
    if (!phone) return res.status(400).json({ message: "Phone required" });
    const list = await MobileMoneyRequest.find({ phoneNumber: phone }).sort({ createdAt: -1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to fetch requests" });
  }
};

export const listAll = async (_req: Request, res: Response) => {
  try {
    const list = await MobileMoneyRequest.find().populate("user").populate("deliveryPersonnel").sort({ createdAt: -1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list requests" });
  }
};

export const listMine = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const list = await MobileMoneyRequest.find({ user: userId }).sort({ createdAt: -1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list requests" });
  }
};

export const listAssignedToMe = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const list = await MobileMoneyRequest.find({ deliveryPersonnel: userId }).sort({ createdAt: -1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list requests" });
  }
};

export const reassign = async (req: Request, res: Response) => {
  try {
    const { requestId, deliveryPersonnelId } = req.body;
    if (!requestId || !deliveryPersonnelId) return res.status(400).json({ message: "Missing fields" });
    const person = await User.findOne({ _id: deliveryPersonnelId, role: "delivery" });
    if (!person) return res.status(404).json({ message: "Delivery personnel not found" });
    const updated = await MobileMoneyRequest.findByIdAndUpdate(requestId, { deliveryPersonnel: person._id, status: "assigned" }, { new: true });
    return res.json(updated);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to reassign" });
  }
};

export const updateStatus = async (req: Request, res: Response) => {
  try {
    const { requestId, status } = req.body;
    if (!requestId || !status) return res.status(400).json({ message: "Missing fields" });
    
    const valid = ["pending", "assigned", "in_progress", "completed", "cancelled"];
    if (!valid.includes(status)) return res.status(400).json({ message: "Invalid status" });
    
    const oldRequest = await MobileMoneyRequest.findById(requestId);
    if (!oldRequest) return res.status(404).json({ message: "Request not found" });
    
    const oldStatus = oldRequest.status || "unknown";
    
    const updated = await MobileMoneyRequest.findByIdAndUpdate(
      requestId, 
      { status }, 
      { new: true }
    );

    if (status !== oldStatus) {
      sendStatusUpdateNotifications(updated, oldStatus, "momo_request").catch((e) =>
        console.error("Failed to send momo status update notifications", e)
      );
    }

    return res.json(updated);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to update status" });
  }
};



export default { createRequest, listAll, listMine, listAssignedToMe, reassign, updateStatus, trackByPhone };


