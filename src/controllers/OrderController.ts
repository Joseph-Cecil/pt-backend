import { Request, Response } from "express";
import mongoose from "mongoose";
import Restaurant from "../models/restaurant";
import User from "../models/user";
import Order from "../models/order";
import { sendNewOrderNotifications, sendStatusUpdateNotifications } from "../utils/orderNotifications";
import { calculateDeliveryFee } from "../utils/deliveryFees";

const getMyorders = async (req: Request, res: Response) => {
  try {
    const orders = await Order.find({ user: req.userId })
      .populate("restaurant")
      .populate("user")
      .populate("deliveryPersonnel");

    res.json(orders);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "something went wrong" });
  }
};

const getRestaurantOrders = async (req: Request, res: Response) => {
  try {
    const restaurantId = req.params.restaurantId;
    const orders = await Order.find({ restaurant: restaurantId })
      .populate("restaurant")
      .populate("user");
    return res.json(orders);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

const getOrder = async (req: Request, res: Response) => {
  try {
    const order = await Order.findById(req.params.orderId)
      .populate("restaurant")
      .populate("user");
    if (!order) return res.sendStatus(404);
    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

type CartItem = {
  menuItemId: string;
  name: string;
  quantity: number;
  price: number;
};

type DeliveryDetails = {
  email: string;
  name: string;
  phoneNumber: string;
  areaName: string;
  streetName: string;
  houseNumber: string;
};

type CheckoutSessionRequest = {
  cartItems: CartItem[];
  deliveryDetails: DeliveryDetails;
  totalAmount: number;
  restaurantId: string;
};

const createCheckoutSession = async (req: Request, res: Response) => {
  try {
    const checkoutSessionRequest: CheckoutSessionRequest = req.body;

    console.log(
      "Incoming request body:",
      JSON.stringify(checkoutSessionRequest, null, 2)
    );

    // Validate request body
    if (
      !checkoutSessionRequest ||
      !checkoutSessionRequest.cartItems ||
      !checkoutSessionRequest.deliveryDetails ||
      !checkoutSessionRequest.restaurantId
    ) {
      return res.status(400).json({ message: "Invalid request data" });
    }

    const { restaurantId } = checkoutSessionRequest;

    console.log("Restaurant ID:", restaurantId);

    // Validate restaurantId and convert to ObjectId
    if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
      return res.status(400).json({ message: "Invalid restaurant ID" });
    }

    const restaurantObjectId = new mongoose.Types.ObjectId(restaurantId);
    const restaurant = await Restaurant.findById(restaurantObjectId);

    if (!restaurant) {
      return res.status(404).json({ message: "Restaurant not found" });
    }

    // Calculate expected delivery fee based on restaurant area
    const expectedDeliveryFee = calculateDeliveryFee(restaurant.areaName);
    const clientDeliveryFee = (req.body as any).deliveryFee;

    // Use client-provided fee or calculate it
    let deliveryFee = expectedDeliveryFee;

    if (clientDeliveryFee !== undefined) {
      // Validate that client sent correct fee (with tolerance for floating point)
      if (Math.abs(clientDeliveryFee - expectedDeliveryFee) > 0.01) {
        console.warn(
          `⚠️ Delivery fee mismatch for ${restaurant.restaurantName} (${restaurant.areaName}). ` +
          `Expected: ₵${expectedDeliveryFee}, Received: ₵${clientDeliveryFee}. Using expected fee.`
        );
      } else {
        deliveryFee = clientDeliveryFee;
      }
    }

    console.log(`📦 Delivery fee for ${restaurant.areaName}: ₵${deliveryFee}`);

    const newOrder = new Order({
      restaurant: restaurant,
      user: req.userId,
      status: "pending",
      deliveryDetails: checkoutSessionRequest.deliveryDetails,
      totalAmount: checkoutSessionRequest.totalAmount,
      deliveryFee: deliveryFee,
      serviceFee: (req.body as any).serviceFee || 0,
      cartItems: checkoutSessionRequest.cartItems,
      createdAt: new Date(),
    });

    await newOrder.save();

    // Auto-assign order to delivery personnel (prefer by areaName, fallback to random)
    try {
      const area = checkoutSessionRequest.deliveryDetails?.areaName;
      let deliveryUser = null;

      // First try to find delivery personnel in same area
      if (area) {
        deliveryUser = await User.findOne({
          role: "delivery",
          areaName: new RegExp(area, "i"),
        });
      }

      // If no delivery personnel in same area, assign randomly
      if (!deliveryUser) {
        const allDeliveryPersonnel = await User.find({ role: "delivery" });
        if (allDeliveryPersonnel.length > 0) {
          deliveryUser =
            allDeliveryPersonnel[
            Math.floor(Math.random() * allDeliveryPersonnel.length)
            ];
        }
      }

      if (deliveryUser) {
        newOrder.deliveryPersonnel = deliveryUser._id as any;
        await newOrder.save();
        console.log(
          `✅ Order auto-assigned to ${deliveryUser.email || deliveryUser.name}`
        );
      } else {
        console.log("⚠️ No delivery personnel available for assignment");
      }
    } catch (autoErr) {
      console.log("❌ Auto-assign failed", autoErr);
    }

    // Send push notifications for new order
    try {
      await sendNewOrderNotifications(newOrder, restaurant);
      console.log("✅ New order notifications sent successfully");
    } catch (e) {
      console.error("❌ Failed to send new order notifications", e);
    }

    return res.status(201).json(newOrder);
  } catch (error: any) {
    console.log("Error:", error);
    res.status(500).json({ message: error.message || "Internal server error" });
  }
};

const updateOrderStatusByShop = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body as { status: string };
    const order = await Order.findById(orderId)
      .populate("restaurant")
      .populate("user");
    if (!order) return res.sendStatus(404);

    // Shop owner can only update to these statuses
    const allowedShopStatuses = ["pending", "preparing", "readyForPickup"];
    if (!allowedShopStatuses.includes(status)) {
      return res.status(400).json({ message: "Invalid status for shop owner" });
    }

    const oldStatus = order.status || "unknown";

    // Update the order
    order.status = status as any;
    await order.save();

    console.log(`✅ Order ${orderId} status updated: ${oldStatus} → ${status}`);

    // Send status update notifications
    try {
      await sendStatusUpdateNotifications(order, oldStatus, "restaurant_order");
      console.log("✅ Status update notifications sent successfully");
    } catch (e) {
      console.error("❌ Failed to send status update notifications", e);
    }

    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

const updateOrderStatusByDelivery = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status, paidAmount } = req.body as {
      status: string;
      paidAmount?: number;
    };
    const order = await Order.findById(orderId)
      .populate("restaurant")
      .populate("user");
    if (!order) return res.sendStatus(404);

    // Delivery personnel can update to ANY status in the order flow
    // This allows them to move the order forward even if shop owners forget
    const allValidStatuses = [
      "pending",
      "preparing",
      "readyForPickup", // Shop owner statuses
      "seen",
      "outForDelivery",
      "paid",
      "delivered", // Delivery personnel statuses
    ];

    if (!allValidStatuses.includes(status)) {
      return res.status(400).json({ message: "Invalid order status" });
    }

    const oldStatus = order.status || "unknown";

    // Update the order status
    order.status = status as any;

    // Only update paidAmount if provided
    if (typeof paidAmount === "number") {
      order.paidAmount = paidAmount;
    }

    await order.save();

    console.log(`✅ Order ${orderId} status updated: ${oldStatus} → ${status}`);
    if (paidAmount) {
      console.log(`💰 Paid amount: ${paidAmount}`);
    }

    // Send status update notifications
    try {
      await sendStatusUpdateNotifications(order, oldStatus, "restaurant_order");
      console.log("✅ Status update notifications sent successfully");
    } catch (e) {
      console.error("❌ Failed to send status update notifications", e);
    }

    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

const rateOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { score, comment } = req.body as { score: number; comment?: string };
    const order = await Order.findById(orderId);
    if (!order) return res.sendStatus(404);
    if (order.user?.toString() !== (req as any).userId)
      return res.sendStatus(403);
    if (order.status !== "delivered")
      return res.status(400).json({ message: "Order not delivered yet" });
    order.rating = { score, comment, createdAt: new Date() } as any;
    await order.save();

    console.log(`⭐ Order ${orderId} rated: ${score}/5`);

    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export default {
  getMyorders,
  createCheckoutSession,
  getRestaurantOrders,
  getOrder,
  updateOrderStatusByShop,
  updateOrderStatusByDelivery,
  rateOrder,
};