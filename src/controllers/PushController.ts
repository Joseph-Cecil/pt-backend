import { Request, Response } from "express";
import User from "../models/user";
import { sendPush } from "../utils/push";

export const saveSubscription = async (req: Request, res: Response) => {
  try {
    const subscription = req.body;
    
    // Validate subscription object
    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ message: "Invalid subscription object" });
    }

    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);
    
    // Update user's push subscription
    user.set("pushSubscription", subscription);
    await user.save();
    
    console.log(`Push subscription saved for user: ${user.email}`);
    return res.status(201).json({ 
      ok: true, 
      message: "Push subscription saved successfully" 
    });
  } catch (err) {
    console.error("Error saving push subscription:", err);
    return res.status(500).json({ message: "Failed to save subscription" });
  }
};

export const removeSubscription = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);
    
    // Remove push subscription
    user.set("pushSubscription", undefined);
    await user.save();
    
    console.log(`Push subscription removed for user: ${user.email}`);
    return res.json({ 
      ok: true, 
      message: "Push subscription removed successfully" 
    });
  } catch (err) {
    console.error("Error removing push subscription:", err);
    return res.status(500).json({ message: "Failed to remove subscription" });
  }
};

export const getSubscriptionStatus = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);
    
    const hasSubscription = !!(user as any).pushSubscription;
    
    return res.json({ 
      hasSubscription,
      subscription: hasSubscription ? (user as any).pushSubscription : null
    });
  } catch (err) {
    console.error("Error getting subscription status:", err);
    return res.status(500).json({ message: "Failed to get subscription status" });
  }
};

export const sendTestNotification = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);

    const subscription = (user as any).pushSubscription;
    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ message: "User is not subscribed to push notifications" });
    }

    await sendPush(subscription, {
      title: "Test Notification",
      body: "Your push notifications are working!",
      type: "status_update",
      data: { sentAt: Date.now() }
    });

    return res.json({ ok: true, message: "Test push notification sent" });
  } catch (err) {
    console.error("Error sending test notification:", err);
    return res.status(500).json({ message: "Failed to send test notification" });
  }
};

export const getVapidKey = async (req: Request, res: Response) => {
  try {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    if (!publicKey) {
      return res.status(500).json({ message: "VAPID keys not configured" });
    }
    
    return res.json({ publicKey });
  } catch (err) {
    console.error("Error getting VAPID key:", err);
    return res.status(500).json({ message: "Failed to get VAPID key" });
  }
};

export default { 
  saveSubscription, 
  removeSubscription, 
  getSubscriptionStatus,
  sendTestNotification,
  getVapidKey
};

