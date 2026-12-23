import cloudinary from "cloudinary";
import { Request, Response } from "express";
import Restaurant from "../models/restaurant";
import mongoose from "mongoose";
import Order from "../models/order";
import User from "../models/user";
import { canShopTransition, isValidStatus } from "../utils/orderStatus";
import { sendStatusUpdateNotifications } from "../utils/orderNotifications";
import { notifyUser } from "../utils/push";
import { findAreaByIdOrSlugOrName } from "../services/geo";
import { stampJobTime } from "../services/orderLifecycle";
import { recomputeVendorRates } from "../services/vendorMetrics";
import { logAdminAction } from "../utils/audit";
import { isAssignedTo } from "../utils/jobGuards";

const parseMaybeJson = (value: unknown) => {
  if (value == null) return value;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
};
const sanitizeMenuItems = (raw: unknown) => {
  if (!Array.isArray(raw)) return [];
  return raw.map((item: any) => ({
    name: item?.name,
    price: item?.price,
    imageUrl: typeof item?.imageUrl === "string" ? item.imageUrl : "",
    description: typeof item?.description === "string" ? item.description : "",
    soldOut: item?.soldOut === true || item?.soldOut === "true",
    soldOutUntil: item?.soldOutUntil || null,
    category: typeof item?.category === "string" ? item.category : "",
  }));
};

const getMyRestaurant = async (req: Request, res: Response) => {
  try {
    const restaurant = await Restaurant.findOne({ user: req.userId });
    if (!restaurant) {
      return res.status(404).json({ message: "Shop not found" });
    }

    res.json(restaurant);
  } catch (error) {
    console.log("error", error);
    res.status(500).json({ message: "Error fetching Shop" });
  }
};

const createMyRestaurant = async (req: Request, res: Response) => {
  try {
    const existingRestaurant = await Restaurant.findOne({ user: req.userId });

    if (existingRestaurant) {
      return res.status(409).json({ message: "User Shop already exists" });
    }

    if (!req.file) {
      return res.status(400).json({ message: "A shop image is required" });
    }

    const imageUrl = await uploadImage(req.file as Express.Multer.File);

    // Build from an explicit allow-list. Passing req.body straight into the
    // model let a caller set `verified: true` and publish an unapproved shop
    // into public search — verification and disabling are admin-only.
    const restaurant = new Restaurant({
      restaurantName: req.body.restaurantName,
      phoneNumber: req.body.phoneNumber,
      areaName: req.body.areaName,
      location: req.body.location,
      estimateDeliveryTime: req.body.estimateDeliveryTime,
      prepTimeMinutes: req.body.prepTimeMinutes,
      category: req.body.category,
      cuisines: req.body.cuisines,
      isOpen: req.body.isOpen !== "false" && req.body.isOpen !== false,
      menuItems: sanitizeMenuItems(req.body.menuItems),
      imageUrl,
      user: new mongoose.Types.ObjectId(req.userId),
      lastUpdated: new Date(),
      verified: false,
      disabled: false,
    });

    const area = await findAreaByIdOrSlugOrName(req.body.areaId || req.body.areaName);
    if (area) {
      restaurant.set("areaId", area._id);
      restaurant.areaName = area.name;
      restaurant.set("deliveryAreaIds", [area._id]);
    }

    const momo = parseMaybeJson(req.body.momoPayout);
    if (momo && typeof momo === "object") restaurant.set("momoPayout", momo);
    const hours = parseMaybeJson(req.body.openingHours);
    if (hours && typeof hours === "object") restaurant.set("openingHours", hours);

    await restaurant.save();

    // Promote the creator so they can actually manage what they just made.
    // Role and verification are separate gates: `shop_owner` grants access to
    // the edit form and the order queue, `verified` controls public visibility
    // and stays with the admin. Without this, a new merchant could create a
    // shop and then be locked out of it until someone approved them.
    const creator = await User.findById(req.userId);
    if (creator && creator.get("role") === "customer") {
      creator.set("role", "shop_owner");
      await creator.save();
    }

    res.status(201).send(restaurant);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Something Went Wrong" });
  }
};

const updateMyRestaurant = async (req: Request, res: Response) => {
  try {
    const restaurant = await Restaurant.findOne({
      user: req.userId,
    });

    if (!restaurant) {
      return res.status(404).json({ message: "Shop Not Found" });
    }

    restaurant.restaurantName = req.body.restaurantName;
    restaurant.phoneNumber = req.body.phoneNumber;
    restaurant.areaName = req.body.areaName;
    restaurant.location = req.body.location;
    restaurant.estimateDeliveryTime = req.body.estimateDeliveryTime;
    restaurant.cuisines = req.body.cuisines;
    restaurant.set("menuItems", sanitizeMenuItems(req.body.menuItems));
    restaurant.lastUpdated = new Date();
    if (req.body.category !== undefined) restaurant.set("category", req.body.category);
    if (req.body.prepTimeMinutes !== undefined) restaurant.set("prepTimeMinutes", req.body.prepTimeMinutes);
    if (req.body.isOpen !== undefined) restaurant.set("isOpen", req.body.isOpen === true || req.body.isOpen === "true");
    if (req.body.openingHours) restaurant.set("openingHours", parseMaybeJson(req.body.openingHours));
    if (req.body.momoPayout) restaurant.set("momoPayout", parseMaybeJson(req.body.momoPayout));

    const area = await findAreaByIdOrSlugOrName(req.body.areaId || req.body.areaName);
    if (area) {
      restaurant.set("areaId", area._id);
      restaurant.areaName = area.name;
    }
    if (Array.isArray(req.body.deliveryAreaIds)) {
      restaurant.set("deliveryAreaIds", req.body.deliveryAreaIds);
    }

    if (req.file) {
      const imageUrl = await uploadImage(req.file as Express.Multer.File);
      restaurant.imageUrl = imageUrl;
    }

    await restaurant.save();
    res.status(200).send(restaurant);
  } catch (error) {
    console.log("error", error);
    res.status(500).json({ message: "Something went wrong" });
  }
};

const getMyRestaurantOrders = async (req: Request, res: Response) => {
  try {
    const restaurant = await Restaurant.findOne({ user: req.userId });

    if (!restaurant) {
      return res.status(404).json({ message: "Restaurant Not Found" });
    }

    // Return the shop's full order history, newest first.
    //
    // This used to filter to ["pending","placed","preparing","readyForPickup"],
    // which had two consequences: accepting an order (pending -> received)
    // made it disappear from the shop's own queue, and every revenue figure on
    // the dashboard — which counts orders in "delivered"/"paid" — was
    // permanently zero, because those statuses were filtered out server-side.
    // The client already splits these into an action queue and analytics.
    const orders = await Order.find({ restaurant: restaurant._id })
      .populate("restaurant")
      .populate("user")
      .sort({ createdAt: -1 });

    res.json(orders);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "something went wrong" });
  }
};

const updateOrderStatus = async (req: Request, res: Response) => {
  try {
      const { orderId } = req.params;
      const { status } = req.body;
      
      // Find the order and populate restaurant
      const order = await Order.findById(orderId).populate("restaurant").populate("user");
      if (!order) {
          return res.status(404).json({ message: "Order not found" });
      }
      
      // Verify the restaurant belongs to the current user
      const restaurant = await Restaurant.findById(order.restaurant);
      if (!restaurant || !restaurant.user || restaurant.user.toString() !== req.userId) {
          return res.status(403).json({ message: "Unauthorized" });
      }
      
      if (!isValidStatus(status)) {
          return res.status(400).json({ message: `Invalid status value: ${status}` });
      }

      const currentStatus = order.status || "pending";

      if (!canShopTransition(currentStatus, status)) {
          return res.status(400).json({
              message: `Cannot move order from "${currentStatus}" to "${status}"`,
          });
      }

      // An order carrying unpriced custom items must not be handed to a rider —
      // they would collect against the customer's guess.
      if (status === "readyForPickup" && order.get("awaitingPriceConfirmation")) {
          return res.status(400).json({
              message: "Confirm the price of the custom items on this order before marking it ready.",
          });
      }

      // Add to status history
      if (!("statusHistory" in order) || !Array.isArray((order as any).statusHistory)) {
          (order as any).statusHistory = [];
      }

      (order as any).statusHistory.push({
          status: status,
          timestamp: new Date(),
          updatedBy: req.userId,
          updatedByRole: "shop_owner",
          note: `Status updated from ${currentStatus} to ${status}`
      });
      
      // Update the status
      order.status = status as any;
      stampJobTime(order, status);
      
      // Mark as shop confirmed when ready for pickup
      if (status === "readyForPickup") {
          (order as any).shopConfirmed = true;
          (order as any).shopConfirmedAt = new Date();
      }
      
      await order.save();

      if (status === "received" || status === "readyForPickup") {
        void recomputeVendorRates(restaurant._id);
      }
      
      // Send status update notifications
      try {
          await sendStatusUpdateNotifications(order, currentStatus, "restaurant_order");
      } catch (e) {
          console.error("Failed to send status update notifications", e);
      }
      
      return res.json(order);
  } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to update order status" });
  }
};

/**
 * Vendor rejects an incoming order (pending/placed only).
 * Optional soldOutMenuItemIds marks those items sold out for the rest of the day.
 */
const rejectOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const reason = String(req.body.reason || "").trim();
    if (reason.length < 2) {
      return res.status(400).json({ message: "Give a short reason" });
    }

    const order = await Order.findById(orderId).populate("user");
    if (!order) return res.status(404).json({ message: "Order not found" });

    const restaurant = await Restaurant.findById(order.restaurant);
    if (!restaurant || !restaurant.user || restaurant.user.toString() !== req.userId) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    if ((order as any).rejection?.rejectedAt) {
      return res.status(400).json({ message: "Order already rejected" });
    }

    const current = order.status || "pending";
    if (!["pending", "placed"].includes(current)) {
      return res.status(400).json({
        message: `Cannot reject after the shop has accepted (status: ${current})`,
      });
    }

    (order as any).rejection = {
      rejectedAt: new Date(),
      reason,
    };
    order.status = "rejected";
    if (!Array.isArray((order as any).statusHistory)) (order as any).statusHistory = [];
    (order as any).statusHistory.push({
      status: "rejected",
      timestamp: new Date(),
      updatedBy: req.userId,
      updatedByRole: "shop_owner",
      note: `Rejected: ${reason}`,
    });
    order.deliveryPersonnel = undefined as any;
    await order.save();

    const soldOutIds: string[] = Array.isArray(req.body.soldOutMenuItemIds)
      ? req.body.soldOutMenuItemIds.map(String)
      : [];
    if (soldOutIds.length) {
      const until = new Date();
      until.setHours(23, 59, 59, 999);
      const items = restaurant.menuItems || [];
      for (const item of items as any[]) {
        if (soldOutIds.includes(String(item._id))) {
          item.soldOut = true;
          item.soldOutUntil = until;
        }
      }
      restaurant.markModified("menuItems");
      await restaurant.save();
    }

    void recomputeVendorRates(restaurant._id);

    try {
      const customer = await User.findById(order.user);
      if (customer) {
        await notifyUser(customer, {
          title: "Order declined",
          body: `The shop could not take this order: ${reason}`,
          orderId: order._id.toString(),
          type: "status_update",
          data: { rejected: true, reason },
        });
      }
    } catch (e) {
      console.error("reject notify failed", e);
    }

    return res.json(order);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to reject order" });
  }
};

/**
 * Shop confirms the real cost of the custom items on an order.
 *
 * Custom items are priced by the customer as a guess ("2 loaves of bread, ~₵20").
 * The shop replaces those guesses with what the items actually cost; the order
 * total is recalculated and the customer is told the revised figure before a
 * rider ever collects against it.
 */
const confirmCustomItemPrices = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { prices } = req.body as { prices: { menuItemId: string; price: number }[] };

    if (!Array.isArray(prices)) {
      return res.status(400).json({ message: "prices must be an array" });
    }

    const order = await Order.findById(orderId).populate("restaurant").populate("user");
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const restaurant = await Restaurant.findById(order.restaurant);
    // The route authorizes superadmin and delivery as well as the shop owner;
    // honour that here so an admin — or the rider standing at the counter —
    // can confirm prices when the shop isn't watching its dashboard.
    const role = (req as any).role as string | undefined;
    const isSuperadmin = role === "superadmin";
    const isAssignedRider =
      role === "delivery" && isAssignedTo(order.deliveryPersonnel, String(req.userId));
    if (
      !restaurant ||
      (!isSuperadmin &&
        !isAssignedRider &&
        (!restaurant.user || restaurant.user.toString() !== req.userId))
    ) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    // A rider may confirm exactly once, while the prices are still awaiting
    // confirmation — after that the shop/admin path owns any corrections.
    if (isAssignedRider) {
      if (!order.get("awaitingPriceConfirmation")) {
        return res
          .status(400)
          .json({ message: "Prices for this order have already been confirmed" });
      }
      if (["delivered", "paid", "cancelled", "rejected"].includes(order.status || "")) {
        return res.status(400).json({ message: "This order can no longer be repriced" });
      }
    }

    const customItems = (order.cartItems || []).filter((i: any) => i.isCustom);
    if (customItems.length === 0) {
      return res.status(400).json({ message: "This order has no custom items" });
    }

    const priceMap = new Map(prices.map((p) => [p.menuItemId, Number(p.price)]));

    for (const item of customItems as any[]) {
      if (!priceMap.has(item.menuItemId)) continue;
      const price = priceMap.get(item.menuItemId)!;
      if (!Number.isFinite(price) || price < 0 || price > 10000) {
        return res.status(400).json({
          message: `Invalid confirmed price for "${item.name}"`,
        });
      }
      item.price = price;
    }

    // Recalculate from the confirmed lines. Fees are untouched — only the goods
    // changed — but grandTotal has to move with them or the rider collects the
    // old estimate.
    const subtotal = (order.cartItems || []).reduce(
      (sum: number, i: any) => sum + Number(i.price || 0) * Number(i.quantity || 0),
      0
    );
    const previousTotal = order.get("grandTotal") || 0;

    order.set("totalAmount", subtotal);
    order.set(
      "grandTotal",
      subtotal + Number(order.get("deliveryFee") || 0) + Number(order.get("serviceFee") || 0)
    );
    order.set("awaitingPriceConfirmation", false);
    order.set("pricesConfirmedAt", new Date());

    await order.save();

    const newTotal = order.get("grandTotal") || 0;

    if (isSuperadmin || isAssignedRider) {
      await logAdminAction({
        actor: String((req as any).userId),
        action: "ORDER_CUSTOM_PRICES_CONFIRMED",
        targetModel: "Order",
        targetId: String(order._id),
        metadata: {
          confirmedByRole: isAssignedRider ? "delivery" : "superadmin",
          previousTotalGhs: previousTotal,
          newTotalGhs: newTotal,
          shopId: String(restaurant._id),
          prices,
        },
        ip: req.ip,
      });
    }

    notifyCustomerOfPriceChange(order, previousTotal, newTotal).catch((e) =>
      console.error("Failed to notify customer of confirmed prices", e)
    );

    return res.json(order);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to confirm item prices" });
  }
};

const notifyCustomerOfPriceChange = async (
  order: any,
  previousTotal: number,
  newTotal: number
) => {
  const customer = await User.findById(order.user);
  if (!customer) return;

  const orderNumber = order._id.toString().slice(-6);
  const changed = Math.abs(newTotal - previousTotal) >= 0.01;

  await notifyUser(customer, {
    title: changed ? "💰 Order total updated" : "✅ Order total confirmed",
    body: changed
      ? `Order #${orderNumber} is now GH₵${newTotal.toFixed(2)} (was GH₵${previousTotal.toFixed(2)}) after the shop priced your custom items.`
      : `Order #${orderNumber} is confirmed at GH₵${newTotal.toFixed(2)}.`,
    orderId: order._id.toString(),
    type: "status_update",
    data: {
      previousTotal: previousTotal.toFixed(2),
      newTotal: newTotal.toFixed(2),
      orderType: "restaurant_order",
    },
  });
};

const uploadImage = async (file: Express.Multer.File) => {
  const image = file;
  const base64Image = image.buffer.toString("base64");
  const dataURI = `data:${image.mimetype};base64,${base64Image}`;

  const uploadResponse = await cloudinary.v2.uploader.upload(dataURI);
  return uploadResponse.url;
};

export default {
  updateOrderStatus,
  rejectOrder,
  confirmCustomItemPrices,
  getMyRestaurant,
  getMyRestaurantOrders,
  createMyRestaurant,
  updateMyRestaurant,
};
