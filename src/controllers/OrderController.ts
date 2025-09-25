import { Request, Response } from "express";
import mongoose from "mongoose";
import Restaurant, { MenuItemType } from "../models/restaurant";
import User from "../models/user";
import { sendPush, sendPushToUsers, PushNotificationPayload } from "../utils/push";
import Order from "../models/order";

const getMyorders = async (req: Request, res: Response) => {
  try {
    const orders = await Order.find({ user: req.userId })
      .populate("restaurant")
      .populate("user")
      .populate("deliveryPersonnel");

      res.json(orders)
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
  totalAmount: Number,
  restaurantId: string;
};

const createCheckoutSession = async (req: Request, res: Response) => {
  try {
    const checkoutSessionRequest: CheckoutSessionRequest = req.body;

    // Log the incoming request body for debugging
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

    // Log the restaurantId for debugging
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

    const newOrder = new Order({
      restaurant: restaurant,
      user: req.userId,
      status: "pending",
      deliveryDetails: checkoutSessionRequest.deliveryDetails,
      totalAmount: checkoutSessionRequest.totalAmount,
      deliveryFee: (req.body as any).deliveryFee || 0,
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
        deliveryUser = await User.findOne({ role: "delivery", areaName: new RegExp(area, "i") });
      }
      
      // If no delivery personnel in same area, assign randomly
      if (!deliveryUser) {
        const allDeliveryPersonnel = await User.find({ role: "delivery" });
        if (allDeliveryPersonnel.length > 0) {
          deliveryUser = allDeliveryPersonnel[Math.floor(Math.random() * allDeliveryPersonnel.length)];
        }
      }
      
      if (deliveryUser) {
        newOrder.deliveryPersonnel = deliveryUser._id as any;
        await newOrder.save();
      }
    } catch (autoErr) {
      console.log("Auto-assign failed", autoErr);
    }

    // Send push notifications for new order
    try {
      await sendNewOrderNotifications(newOrder, restaurant);
    } catch (e) {
      console.error("Failed to send new order notifications", e);
    }

    return res.status(201).json(newOrder);
  } catch (error: any) {
    console.log("Error:", error);
    res.status(500).json({ message: error.message || "Internal server error" });
  }
};

// Helper function to send notifications for new orders
const sendNewOrderNotifications = async (order: any, restaurant: any) => {
  const notifications: Promise<void>[] = [];

  // Notify shop owner
  try {
    const restaurantPopulated = await Restaurant.findById(restaurant._id).populate("user");
    const shopUser = (restaurantPopulated as any)?.user;
    if (shopUser && typeof shopUser.fcmToken === 'string' && shopUser.fcmToken.length > 0) {
      const shopFcmToken: string = shopUser.fcmToken as string;
      notifications.push((async () => {
        await sendPush(shopFcmToken, {
          title: "New Order Received! 🎉",
          body: `Order #${order._id.toString().slice(-6)} - ${order.cartItems.length} items - $${order.totalAmount}`,
          orderId: order._id.toString(),
          type: 'new_order',
          data: { restaurantName: restaurant.restaurantName }
        });
      })());
    }
  } catch (e) {
    console.error("Failed to notify shop owner", e);
  }

  // Notify delivery personnel if assigned
  if (order.deliveryPersonnel) {
    try {
      const deliveryUser = await User.findById(order.deliveryPersonnel);
      if (deliveryUser && typeof deliveryUser.fcmToken === 'string' && deliveryUser.fcmToken.length > 0) {
        const deliveryFcmToken: string = deliveryUser.fcmToken as string;
        notifications.push((async () => {
          await sendPush(deliveryFcmToken, {
            title: "New Delivery Assignment! 🚚",
            body: `Order #${order._id.toString().slice(-6)} from ${restaurant.restaurantName}`,
            orderId: order._id.toString(),
            type: 'new_order',
            data: { restaurantName: restaurant.restaurantName, area: order.deliveryDetails.areaName }
          });
        })());
      }
    } catch (e) {
      console.error("Failed to notify delivery personnel", e);
    }
  }

  // Notify all superadmins
  try {
    const superadmins = await User.find({ role: "superadmin" });
    if (superadmins.length > 0) {
      notifications.push((async () => {
        await sendPushToUsers(superadmins, {
          title: "New Order Placed! 📊",
          body: `Order #${order._id.toString().slice(-6)} from ${restaurant.restaurantName}`,
          orderId: order._id.toString(),
          type: 'new_order',
          data: { restaurantName: restaurant.restaurantName, totalAmount: order.totalAmount }
        });
      })());
    }
  } catch (e) {
    console.error("Failed to notify superadmins", e);
  }

  // Wait for all notifications to complete
  await Promise.allSettled(notifications);
};

const updateOrderStatusByShop = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body as { status: string };
    const order = await Order.findById(orderId).populate("restaurant").populate("user");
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

    // Send status update notifications
    try {
      await sendStatusUpdateNotifications(order, oldStatus, "shop_owner");
    } catch (e) {
      console.error("Failed to send status update notifications", e);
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
    const { status, paidAmount } = req.body as { status: string; paidAmount?: number };
    const order = await Order.findById(orderId).populate("restaurant").populate("user");
    if (!order) return res.sendStatus(404);
    
    // Delivery personnel can update to ANY status in the order flow
    // This allows them to move the order forward even if shop owners forget
    const allValidStatuses = [
      "pending", "preparing", "readyForPickup", // Shop owner statuses
      "seen", "outForDelivery", "paid", "delivered" // Delivery personnel statuses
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

    // Send status update notifications
    try {
      await sendStatusUpdateNotifications(order, oldStatus, "delivery");
    } catch (e) {
      console.error("Failed to send status update notifications", e);
    }

    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

// Helper function to send notifications for order status updates
const sendStatusUpdateNotifications = async (order: any, oldStatus: string, updatedByRole: string) => {
  const notifications: Promise<void>[] = [];

  // Notify the customer (order user)
  try {
    const customer = await User.findById(order.user);
    if (customer && typeof customer.fcmToken === 'string' && customer.fcmToken.length > 0) {
      const customerFcmToken: string = customer.fcmToken as string;
      const statusMessages: Record<string, string> = {
        "preparing": "Your order is being prepared! 👨‍🍳",
        "readyForPickup": "Your order is ready for pickup! 🎉",
        "outForDelivery": "Your order is out for delivery! 🚚",
        "delivered": "Your order has been delivered! 📦",
        "paid": "Payment received! Thank you! 💳"
      };

      const message = statusMessages[order.status] || `Your order status has been updated to: ${order.status}`;
      
      notifications.push((async () => {
        await sendPush(customerFcmToken, {
          title: "Order Status Update 📱",
          body: message,
          orderId: order._id.toString(),
          type: 'status_update',
          data: { 
            oldStatus, 
            newStatus: order.status,
            restaurantName: (order.restaurant as any)?.restaurantName 
          }
        });
      })());
    }
  } catch (e) {
    console.error("Failed to notify customer", e);
  }

  // Notify superadmins when order is marked as paid
  if (order.status === "paid") {
    try {
      const superadmins = await User.find({ role: "superadmin" });
      if (superadmins.length > 0) {
        notifications.push((async () => {
          await sendPushToUsers(superadmins, {
            title: "Order Payment Received! 💰",
            body: `Order #${order._id.toString().slice(-6)} has been paid - $${order.paidAmount || order.totalAmount}`,
            orderId: order._id.toString(),
            type: 'order_paid',
            data: { 
              amount: order.paidAmount || order.totalAmount,
              restaurantName: (order.restaurant as any)?.restaurantName 
            }
          });
        })());
      }
    } catch (e) {
      console.error("Failed to notify superadmins of payment", e);
    }
  }

  // Notify shop owner for certain status changes
  if (["outForDelivery", "delivered", "paid"].includes(order.status)) {
    try {
      const restaurant = await Restaurant.findById(order.restaurant).populate("user");
      const shopUser = (restaurant as any)?.user;
      if (shopUser && typeof shopUser.fcmToken === 'string' && shopUser.fcmToken.length > 0) {
        const shopFcmToken: string = shopUser.fcmToken as string;
        const shopMessages: Record<string, string> = {
          "outForDelivery": "Order is out for delivery! 🚚",
          "delivered": "Order has been delivered! 📦",
          "paid": "Order payment received! 💰"
        };

        notifications.push((async () => {
          await sendPush(shopFcmToken, {
            title: "Order Status Update 📊",
            body: shopMessages[order.status] || `Order #${order._id.toString().slice(-6)} status: ${order.status}`,
            orderId: order._id.toString(),
            type: 'status_update',
            data: { 
              oldStatus, 
              newStatus: order.status,
              orderId: order._id.toString()
            }
          });
        })());
      }
    } catch (e) {
      console.error("Failed to notify shop owner", e);
    }
  }

  // Wait for all notifications to complete
  await Promise.allSettled(notifications);
};

const rateOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { score, comment } = req.body as { score: number; comment?: string };
    const order = await Order.findById(orderId);
    if (!order) return res.sendStatus(404);
    if (order.user?.toString() !== (req as any).userId) return res.sendStatus(403);
    if (order.status !== "delivered") return res.status(400).json({ message: "Order not delivered yet" });
    order.rating = { score, comment, createdAt: new Date() } as any;
    await order.save();
    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export default { getMyorders, createCheckoutSession, getRestaurantOrders, getOrder, updateOrderStatusByShop, updateOrderStatusByDelivery, rateOrder };
