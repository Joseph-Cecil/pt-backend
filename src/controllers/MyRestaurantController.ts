import cloudinary from "cloudinary";
import { Request, Response } from "express";
import Restaurant from "../models/restaurant";
import mongoose from "mongoose";
import Order from "../models/order";
import { sendPush, sendPushToUsers, PushNotificationPayload } from "../utils/push";
import User from "../models/user";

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

    const imageUrl = await uploadImage(req.file as Express.Multer.File);

    const restaurant = new Restaurant(req.body);
    restaurant.imageUrl = imageUrl;
    restaurant.user = new mongoose.Types.ObjectId(req.userId);
    restaurant.lastUpdated = new Date();
    // ensure the creator has a shop_owner role; leave verification to superadmin

    await restaurant.save();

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
    restaurant.menuItems = req.body.menuItems;
    restaurant.lastUpdated = new Date();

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

    // Define statuses that shop owners should see
    const SHOP_MANAGEABLE_STATUSES = ["pending", "placed", "preparing", "readyForPickup"];

    const orders = await Order.find({ 
      restaurant: restaurant._id,
      status: { $in: SHOP_MANAGEABLE_STATUSES } // Filter at database level
    })
    .populate("restaurant")
    .populate("user")
    .sort({ createdAt: -1 }); // Sort by newest first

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
      
      // Define allowed statuses for shop owners
      const SHOP_OWNER_STATUSES = ["received", "preparing", "readyForPickup"];
      
      if (!SHOP_OWNER_STATUSES.includes(status)) {
          return res.status(400).json({ 
              message: "Invalid status. Shop owners can only update to: received, preparing, or readyForPickup" 
          });
      }
      
      // Check valid transition
      const VALID_TRANSITIONS: Record<string, string[]> = {
          pending: ["received"],
          placed: ["received"],
          received: ["preparing"],
          preparing: ["readyForPickup"],
          // Shop owners cannot change these statuses
          readyForPickup: [],
          seen: [],
          outForDelivery: [],
          delivered: [],
          paid: []
      };
      
      const currentStatus = order.status || "pending";
      const allowedTransitions = VALID_TRANSITIONS[currentStatus] || [];
      
      if (!allowedTransitions.includes(status)) {
          return res.status(400).json({ 
              message: `Cannot change status from ${currentStatus} to ${status}` 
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
      
      // Mark as shop confirmed when ready for pickup
      if (status === "readyForPickup") {
          (order as any).shopConfirmed = true;
          (order as any).shopConfirmedAt = new Date();
      }
      
      await order.save();
      
      // Send status update notifications
      try {
          await sendStatusUpdateNotifications(order, currentStatus, "shop_owner");
      } catch (e) {
          console.error("Failed to send status update notifications", e);
      }
      
      return res.json(order);
  } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to update order status" });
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
        "received": "Your order has been received! 📋",
        "preparing": "Your order is being prepared! 👨‍🍳",
        "readyForPickup": "Your order is ready for pickup! 🎉"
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

  // Notify delivery personnel if assigned and order is ready for pickup
  if (order.status === "readyForPickup" && order.deliveryPersonnel) {
    try {
      const deliveryUser = await User.findById(order.deliveryPersonnel);
      if (deliveryUser && typeof deliveryUser.fcmToken === 'string' && deliveryUser.fcmToken.length > 0) {
        const deliveryFcmToken: string = deliveryUser.fcmToken as string;
        notifications.push((async () => {
          await sendPush(deliveryFcmToken, {
            title: "Order Ready for Pickup! 🚚",
            body: `Order #${order._id.toString().slice(-6)} is ready for pickup from ${(order.restaurant as any)?.restaurantName}`,
            orderId: order._id.toString(),
            type: 'order_ready',
            data: { 
              restaurantName: (order.restaurant as any)?.restaurantName,
              orderId: order._id.toString()
            }
          });
        })());
      }
    } catch (e) {
      console.error("Failed to notify delivery personnel", e);
    }
  }

  // Wait for all notifications to complete
  await Promise.allSettled(notifications);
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
  getMyRestaurant,
  getMyRestaurantOrders,
  createMyRestaurant,
  updateMyRestaurant,
};
