import { Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import "../middleware/auth";
import GroupOrder from "../models/groupOrder";
import Restaurant from "../models/restaurant";
import Order from "../models/order";
import User from "../models/user";
import { resolveBaseDeliveryFeeGhs } from "../utils/deliveryFees";
import { availableFromMenu, cartSubtotal, priceNewCart } from "../services/menuPricing";
import { finishPlacingOrder, resolveDelivery } from "../services/orderPlacement";
import { shopUnavailableReason } from "../services/shopAvailability";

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
    const closes = new Date(closesAt);
    if (!Number.isFinite(closes.getTime()) || closes <= new Date()) {
      return res.status(400).json({ message: "Pick a closing time in the future" });
    }
    const restaurant = mongoose.Types.ObjectId.isValid(String(restaurantId))
      ? await Restaurant.findById(restaurantId)
      : null;
    if (!restaurant) return res.status(404).json({ message: "Shop not found" });
    const unavailable = shopUnavailableReason(restaurant);
    if (unavailable) return res.status(400).json({ message: unavailable });

    const priced = priceNewCart(restaurant.menuItems, Array.isArray(cartItems) ? cartItems : []);
    if ("error" in priced) return res.status(400).json({ message: priced.error });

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
      closesAt: closes,
      splitMode: "host_pays",
      // Replaced by the real quote for the drop-off area when the group closes.
      deliveryFee: await resolveBaseDeliveryFeeGhs(),
      members: [
        {
          user: req.userId,
          name: hostName || "Host",
          cartItems: priced.items,
          subtotal: priced.subtotal,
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
    const code = String(req.params.code).toUpperCase();
    const doc = await GroupOrder.findOne({ code });
    if (!doc) return res.status(404).json({ message: "Group not found" });
    if (doc.status !== "open" || new Date(doc.closesAt) < new Date()) {
      return res.status(400).json({ message: "This group is closed" });
    }
    const { name, cartItems } = req.body;
    if (typeof name !== "string" || !name.trim() || !Array.isArray(cartItems) || cartItems.length === 0) {
      return res.status(400).json({ message: "name and cartItems are required" });
    }
    const restaurant = await Restaurant.findById(doc.restaurant);
    if (!restaurant) return res.status(404).json({ message: "Shop not found" });
    const priced = priceNewCart(restaurant.menuItems, cartItems);
    if ("error" in priced) return res.status(400).json({ message: priced.error });

    // Only while still open, so nobody is added after the host has ordered.
    const joined = await GroupOrder.findOneAndUpdate(
      { _id: doc._id, status: "open" },
      {
        $push: {
          members: {
            user: req.userId,
            name: name.trim().slice(0, 80),
            cartItems: priced.items,
            subtotal: priced.subtotal,
            paymentStatus: "covered_by_host",
          },
        },
      },
      { new: true }
    );
    if (!joined) return res.status(400).json({ message: "This group is closed" });
    return res.json(joined);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to join" });
  }
};

export const closeAndOrder = async (req: Request, res: Response) => {
  try {
    const group = await GroupOrder.findById(req.params.id);
    if (!group) return res.status(404).json({ message: "Not found" });
    if (String(group.host) !== String(req.userId)) {
      return res.status(403).json({ message: "Only the host can close this group" });
    }
    if (group.status !== "open") {
      return res.status(400).json({ message: "Group is not open" });
    }

    const restaurant = await Restaurant.findById(group.restaurant);
    if (!restaurant) return res.status(404).json({ message: "Shop not found" });
    const unavailable = shopUnavailableReason(restaurant);
    if (unavailable) return res.status(400).json({ message: unavailable });

    const host = await User.findById(group.host);
    const phoneNumber = host?.phoneNumber || host?.get("whatsappNumber");
    if (!host || !host.areaName || !phoneNumber) {
      return res.status(400).json({
        message: "Add your delivery area and phone number to your profile, then place the order.",
      });
    }
    const delivery = await resolveDelivery(restaurant, host.areaName);
    if ("error" in delivery) return res.status(400).json({ message: delivery.error });
    const { sellerArea, deliverTo, deliveryFee } = delivery;

    // Claim the group first: a double tap can't order twice, and nobody can
    // join after the items are read.
    const doc = await GroupOrder.findOneAndUpdate(
      { _id: group._id, status: "open" },
      { $set: { status: "ordered" } },
      { new: true }
    );
    if (!doc) return res.status(400).json({ message: "Group is not open" });
    const reopen = () =>
      GroupOrder.updateOne({ _id: doc._id, placedOrder: null }, { $set: { status: "open" } });

    let order;
    const leftOut: string[] = [];
    try {
      // Today's menu decides names, prices and availability.
      for (const member of doc.members as any[]) {
        const current = availableFromMenu(restaurant.menuItems, member.cartItems || []);
        leftOut.push(...current.leftOut);
        member.set("cartItems", current.items);
        member.set("subtotal", cartSubtotal(current.items));
      }
      const items = (doc.members as any[]).flatMap((m) =>
        m.cartItems.map((i: any) => ({
          menuItemId: i.menuItemId,
          name: i.name,
          quantity: i.quantity,
          price: i.price,
          isCustom: false,
        }))
      );
      if (items.length === 0) {
        await reopen();
        return res.status(400).json({
          message: leftOut.length
            ? "Everything in this group is sold out or off the menu"
            : "Nobody has added items yet",
        });
      }

      const subtotal = cartSubtotal(items);
      order = await Order.create({
        user: doc.host,
        restaurant: restaurant._id,
        cartItems: items,
        deliveryDetails: {
          email: host.email || "",
          name: host.name || "Host",
          phoneNumber,
          areaName: deliverTo.name,
          streetName: host.streetName || "",
          houseNumber: host.houseNumber || "",
        },
        deliveryAreaId: deliverTo._id,
        sellerAreaId: sellerArea._id,
        totalAmount: subtotal,
        deliveryFee,
        grandTotal: subtotal + deliveryFee,
        status: "pending",
        channel: "app",
        priority: true,
      });
    } catch (err) {
      await reopen();
      throw err;
    }

    doc.set("deliveryFee", deliveryFee);
    doc.set("placedOrder", order._id);
    await doc.save();
    await finishPlacingOrder(order, restaurant, { sellerArea, deliverTo });

    await doc.populate([
      { path: "restaurant", select: "restaurantName imageUrl areaName" },
      { path: "host", select: "name" },
    ]);
    return res.json({ group: doc, order, leftOut });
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
