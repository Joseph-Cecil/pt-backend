import { Request, Response } from "express";
import mongoose from "mongoose";
import Restaurant from "../models/restaurant";
import User from "../models/user";
import Order from "../models/order";
import { sendNewOrderNotifications, sendStatusUpdateNotifications } from "../utils/orderNotifications";
import { calculateDeliveryFee } from "../utils/deliveryFees";
import { canDeliveryTransition, isValidStatus } from "../utils/orderStatus";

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

    // Validate cart items against restaurant's authoritative menu and calculate total server-side
    const menuItemMap = new Map(
      restaurant.menuItems.map((item) => [item._id.toString(), item])
    );

    for (const cartItem of checkoutSessionRequest.cartItems) {
      if (!menuItemMap.has(cartItem.menuItemId)) {
        return res.status(400).json({ message: `Menu item not found: ${cartItem.menuItemId}` });
      }
      if (cartItem.quantity < 1 || !Number.isInteger(cartItem.quantity)) {
        return res.status(400).json({ message: "Invalid item quantity" });
      }
    }

    // Total is calculated from server prices — client-submitted prices are ignored
    const calculatedTotal = checkoutSessionRequest.cartItems.reduce((sum, item) => {
      const menuItem = menuItemMap.get(item.menuItemId)!;
      return sum + (menuItem.price ?? 0) * item.quantity;
    }, 0);

    // Delivery fee is always calculated server-side
    const deliveryFee = calculateDeliveryFee(restaurant.areaName);

    // Build cart with authoritative server-side names and prices
    const sanitizedCartItems = checkoutSessionRequest.cartItems.map((item) => {
      const menuItem = menuItemMap.get(item.menuItemId)!;
      return {
        menuItemId: item.menuItemId,
        name: menuItem.name ?? item.name,
        quantity: item.quantity,
        price: menuItem.price ?? 0,
      };
    });

    const newOrder = new Order({
      restaurant: restaurant,
      user: req.userId,
      status: "pending",
      deliveryDetails: checkoutSessionRequest.deliveryDetails,
      totalAmount: calculatedTotal,
      deliveryFee,
      serviceFee: 0, // calculated by backend only — not accepted from client
      cartItems: sanitizedCartItems,
      createdAt: new Date(),
    });

    await newOrder.save();

    // Auto-assign order to delivery personnel (prefer by areaName, fallback to random)
    try {
      const area = checkoutSessionRequest.deliveryDetails?.areaName;
      let deliveryUser = null;

      // First try to find delivery personnel in same area
      if (area) {
        const escapedArea = area.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        deliveryUser = await User.findOne({
          role: "delivery",
          areaName: new RegExp(escapedArea, "i"),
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

    // Send push notifications without blocking the response
    sendNewOrderNotifications(newOrder, restaurant).catch((e) =>
      console.error("❌ Failed to send new order notifications", e)
    );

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

    sendStatusUpdateNotifications(order, oldStatus, "restaurant_order").catch((e) =>
      console.error("❌ Failed to send status update notifications", e)
    );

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

    if (!isValidStatus(status)) {
      return res.status(400).json({ message: "Invalid order status" });
    }

    const oldStatus = order.status || "pending";

    if (!canDeliveryTransition(oldStatus, status)) {
      return res.status(400).json({
        message: `Cannot move order from "${oldStatus}" to "${status}"`,
      });
    }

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

    sendStatusUpdateNotifications(order, oldStatus, "restaurant_order").catch((e) =>
      console.error("❌ Failed to send status update notifications", e)
    );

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