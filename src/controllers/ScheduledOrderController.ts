import { Request, Response } from "express";
import "../middleware/auth";
import ScheduledOrder from "../models/scheduledOrder";
import Restaurant from "../models/restaurant";
import { nextFromCadence, materializeDue } from "../services/scheduledOrders";

export { nextFromCadence, materializeDue };

export const listMine = async (req: Request, res: Response) => {
  try {
    const list = await ScheduledOrder.find({ user: req.userId })
      .populate("restaurant", "restaurantName imageUrl areaName")
      .sort({ nextRunAt: 1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list schedules" });
  }
};

export const create = async (req: Request, res: Response) => {
  try {
    const {
      restaurantId,
      cartItems,
      deliveryDetails,
      cadence,
      daysOfWeek,
      dayOfMonth,
      timeOfDay,
      tipGhs,
    } = req.body;
    if (!restaurantId || !Array.isArray(cartItems) || cartItems.length === 0 || !deliveryDetails || !cadence || !timeOfDay) {
      return res.status(400).json({ message: "Missing required fields" });
    }
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) return res.status(404).json({ message: "Shop not found" });

    const nextRunAt = nextFromCadence(
      cadence,
      new Date(),
      Array.isArray(daysOfWeek) ? daysOfWeek.map(Number) : [],
      dayOfMonth != null ? Number(dayOfMonth) : undefined,
      String(timeOfDay)
    );

    const doc = await ScheduledOrder.create({
      user: req.userId,
      restaurant: restaurant._id,
      cartItems,
      deliveryDetails,
      cadence,
      daysOfWeek: Array.isArray(daysOfWeek) ? daysOfWeek : [],
      dayOfMonth,
      timeOfDay,
      nextRunAt,
      active: true,
      priority: true,
      tipGhs: Number(tipGhs) || 0,
    });
    return res.status(201).json(doc);
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ message: e.message || "Failed to create schedule" });
  }
};

export const pause = async (req: Request, res: Response) => {
  try {
    const doc = await ScheduledOrder.findOne({ _id: req.params.id, user: req.userId });
    if (!doc) return res.status(404).json({ message: "Not found" });
    doc.set("active", Boolean(req.body.active));
    await doc.save();
    return res.json(doc);
  } catch (e) {
    return res.status(500).json({ message: "Failed" });
  }
};

export const remove = async (req: Request, res: Response) => {
  try {
    const deleted = await ScheduledOrder.findOneAndDelete({ _id: req.params.id, user: req.userId });
    if (!deleted) return res.status(404).json({ message: "Not found" });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ message: "Failed" });
  }
};

export default { listMine, create, pause, remove, materializeDue, nextFromCadence };
