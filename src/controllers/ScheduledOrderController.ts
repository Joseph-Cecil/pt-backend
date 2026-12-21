import { Request, Response } from "express";
import "../middleware/auth";
import ScheduledOrder from "../models/scheduledOrder";
import Restaurant from "../models/restaurant";
import mongoose from "mongoose";
import {
  nextFromCadence,
  materializeDue,
  priceFromMenu,
  MAX_SCHEDULED_ITEM_QUANTITY,
  MAX_SCHEDULED_TIP_GHS,
} from "../services/scheduledOrders";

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
    if (!["once", "weekly", "monthly"].includes(cadence)) {
      return res.status(400).json({ message: "Cadence must be once, weekly or monthly" });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(timeOfDay))) {
      return res.status(400).json({ message: "Time must be HH:MM" });
    }
    const tip = Number(tipGhs) || 0;
    if (tip < 0 || tip > MAX_SCHEDULED_TIP_GHS) {
      return res.status(400).json({ message: "Tip is too large" });
    }
    for (const item of cartItems) {
      const quantity = Number(item?.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_SCHEDULED_ITEM_QUANTITY) {
        return res.status(400).json({ message: "Invalid item quantity" });
      }
    }
    if (!mongoose.Types.ObjectId.isValid(String(restaurantId))) {
      return res.status(404).json({ message: "Shop not found" });
    }
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) return res.status(404).json({ message: "Shop not found" });

    const { items, missing } = priceFromMenu(restaurant.menuItems || [], cartItems);
    if (missing.length > 0) {
      return res.status(400).json({ message: `Menu item not found: ${missing[0]}` });
    }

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
      cartItems: items,
      deliveryDetails,
      cadence,
      daysOfWeek: Array.isArray(daysOfWeek) ? daysOfWeek : [],
      dayOfMonth,
      timeOfDay,
      nextRunAt,
      active: true,
      priority: true,
      tipGhs: tip,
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
    const active = Boolean(req.body.active);
    const now = new Date();
    // A run missed while paused is skipped rather than placed the moment it resumes.
    if (active && !doc.active && doc.nextRunAt <= now) {
      doc.set(
        "nextRunAt",
        nextFromCadence(doc.cadence, now, doc.daysOfWeek || [], doc.dayOfMonth, doc.timeOfDay)
      );
    }
    doc.set("active", active);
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
