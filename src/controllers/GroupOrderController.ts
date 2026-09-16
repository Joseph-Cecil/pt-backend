import { Request, Response } from "express";
import crypto from "crypto";
import "../middleware/auth";
import GroupOrder from "../models/groupOrder";
import Restaurant from "../models/restaurant";
import Order from "../models/order";
import User from "../models/user";
import { BASE_DELIVERY_FEE_GHS } from "../utils/deliveryFees";

const makeCode = () => `LUNCH-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

/**
 * v1: host_pays only. each_pays needs MoMo payment intents — not shipped.
 */
export const create = async (req: Request, res: Response) => {
  try {
    const { restaurantId, closesAt, hostName, cartItems } = req.body;
    if (!restaurantId || !closesAt) {
      return res.status(400).json({ message: "restaurantId and closesAt are required" });
    }
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) return res.status(404).json({ message: "Shop not found" });

    const items = Array.isArray(cartItems) ? cartItems : [];
    const subtotal = items.reduce(
      (s: number, i: any) => s + Number(i.price) * Number(i.quantity),
      0
    );

    let code = makeCode();
    for (let i = 0; i < 5; i++) {
      const clash = await GroupOrder.findOne({ code });
      if (!clash) break;
      code = makeCode();
    }

    const doc = await GroupOrder.create({
      code,
      host: req.userId,
      restaurant: restaurant._id,
      closesAt: new Date(closesAt),
      splitMode: "host_pays",
      deliveryFee: BASE_DELIVERY_FEE_GHS,
      members: [
        {
          user: req.userId,
          name: hostName || "Host",
          cartItems: items,
          subtotal,
          paymentStatus: "covered_by_host",
        },
      ],
      status: "open",
    });
    return res.status(201).json(doc);
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ message: e.message || "Failed to create group" });
  }
};

export const getByCode = async (req: Request, res: Response) => {
  try {
    const doc = await GroupOrder.findOne({ code: String(req.params.code).toUpperCase() })
      .populate("restaurant", "restaurantName imageUrl areaName")
      .populate("host", "name");
    if (!doc) return res.status(404).json({ message: "Group not found" });
    return res.json(doc);
  } catch (e) {
    return res.status(500).json({ message: "Failed" });
  }
};

export const join = async (req: Request, res: Response) => {
  try {
    const doc = await GroupOrder.findOne({ code: String(req.params.code).toUpperCase() });
    if (!doc) return res.status(404).json({ message: "Group not found" });
    if (doc.status !== "open" || new Date(doc.closesAt) < new Date()) {
      return res.status(400).json({ message: "This group is closed" });
    }
    const { name, cartItems } = req.body;
    const items = Array.isArray(cartItems) ? cartItems : [];
    if (!name || items.length === 0) {
      return res.status(400).json({ message: "name and cartItems are required" });
    }
    const subtotal = items.reduce(
      (s: number, i: any) => s + Number(i.price) * Number(i.quantity),
      0
    );
    doc.members.push({
      user: req.userId,
      name,
      cartItems: items,
      subtotal,
      paymentStatus: "covered_by_host",
    } as any);
    await doc.save();
    return res.json(doc);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to join" });
  }
};

export const closeAndOrder = async (req: Request, res: Response) => {
  try {
    const doc = await GroupOrder.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Not found" });
    if (String(doc.host) !== String(req.userId)) {
      return res.status(403).json({ message: "Only the host can close this group" });
    }
    if (doc.status !== "open") {
      return res.status(400).json({ message: "Group is not open" });
    }

    const allItems: any[] = [];
    let subtotal = 0;
    for (const m of doc.members) {
      for (const item of m.cartItems || []) {
        allItems.push(item);
        subtotal += Number(item.price) * Number(item.quantity);
      }
    }
    if (allItems.length === 0) {
      return res.status(400).json({ message: "Nobody has added items yet" });
    }

    const delivery = Number(doc.deliveryFee) || BASE_DELIVERY_FEE_GHS;
    const hostUser = await User.findById(doc.host);
    const order = await Order.create({
      user: doc.host,
      restaurant: doc.restaurant,
      cartItems: allItems,
      deliveryDetails: {
        email: hostUser?.email || "",
        name: hostUser?.name || "Host",
        phoneNumber: hostUser?.phoneNumber || "",
        areaName: hostUser?.areaName || "",
        streetName: hostUser?.streetName || "",
        houseNumber: hostUser?.houseNumber || "",
      },
      totalAmount: subtotal,
      deliveryFee: delivery,
      grandTotal: subtotal + delivery,
      status: "placed",
      channel: "app",
      priority: true,
    });

    doc.status = "ordered";
    doc.set("placedOrder", order._id);
    await doc.save();
    return res.json({ group: doc, order });
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ message: e.message || "Failed to place group order" });
  }
};

export const listMine = async (req: Request, res: Response) => {
  try {
    const list = await GroupOrder.find({
      $or: [{ host: req.userId }, { "members.user": req.userId }],
    })
      .populate("restaurant", "restaurantName")
      .sort({ createdAt: -1 })
      .limit(30);
    return res.json(list);
  } catch (e) {
    return res.status(500).json({ message: "Failed" });
  }
};

export default { create, getByCode, join, closeAndOrder, listMine };
