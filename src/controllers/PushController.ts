import { Request, Response } from "express";
import User from "../models/user";
import { messaging } from "../utils/firebaseAdmin"; // ✅ Fixed: capital A
import { MulticastMessage } from "firebase-admin/messaging";

// Save FCM token
export const saveFCMToken = async (req: Request, res: Response) => {
  try {
    const { fcmToken } = req.body;
    
    if (!fcmToken || typeof fcmToken !== 'string') {
      return res.status(400).json({ message: "Invalid FCM token" });
    }

    const user = await User.findById((req as any).userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    
    user.set("fcmToken", fcmToken);
    user.set("notificationsEnabled", true);
    await user.save();
    
    console.log(`✅ FCM token saved for user: ${user.email}`);
    return res.status(201).json({ 
      success: true,
      message: "FCM token saved successfully" 
    });
  } catch (err) {
    console.error("❌ Error saving FCM token:", err);
    return res.status(500).json({ message: "Failed to save FCM token" });
  }
};

// Remove FCM token
export const removeFCMToken = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    
    user.set("fcmToken", null);
    user.set("notificationsEnabled", false);
    await user.save();
    
    console.log(`✅ FCM token removed for user: ${user.email}`);
    return res.json({ 
      success: true,
      message: "FCM token removed successfully" 
    });
  } catch (err) {
    console.error("❌ Error removing FCM token:", err);
    return res.status(500).json({ message: "Failed to remove FCM token" });
  }
};

// Get FCM status
export const getFCMStatus = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    
    const hasFCMToken = !!(user as any).fcmToken;
    
    return res.json({ 
      hasFCMToken,
      hasPushSubscription: false,
      fcmToken: hasFCMToken ? (user as any).fcmToken : null,
      pushSubscription: null
    });
  } catch (err) {
    console.error("❌ Error getting FCM status:", err);
    return res.status(500).json({ message: "Failed to get FCM status" });
  }
};

// Send test notification via FCM
export const sendTestNotification = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const fcmToken = (user as any).fcmToken;
    if (!fcmToken) {
      return res.status(400).json({ 
        message: "User does not have an FCM token" 
      });
    }

    // Send FCM notification
    const message = {
      notification: {
        title: "🔔 Test Notification",
        body: "Your push notifications are working perfectly!",
      },
      data: {
        type: "test",
        sentAt: Date.now().toString()
      },
      token: fcmToken
    };

    const response = await messaging.send(message);
    console.log(`✅ Test notification sent successfully:`, response);

    return res.json({ 
      success: true,
      message: "Test notification sent",
      messageId: response
    });
  } catch (err: any) {
    console.error("❌ Error sending test notification:", err);
    
    // Handle invalid token
    if (err.code === 'messaging/invalid-registration-token' || 
        err.code === 'messaging/registration-token-not-registered') {
      const user = await User.findById((req as any).userId);
      if (user) {
        user.set("fcmToken", null);
        await user.save();
      }
      return res.status(400).json({ 
        message: "Invalid FCM token - please re-subscribe" 
      });
    }
    
    return res.status(500).json({ message: "Failed to send test notification" });
  }
};

// Get Firebase config (VAPID key for frontend)
export const getFirebaseConfig = async (req: Request, res: Response) => {
  try {
    return res.json({
      vapidKey: process.env.FIREBASE_VAPID_KEY
    });
  } catch (err) {
    console.error("❌ Error getting Firebase config:", err);
    return res.status(500).json({ message: "Failed to get config" });
  }
};

export default { 
  saveFCMToken,
  removeFCMToken, 
  getFCMStatus,
  sendTestNotification,
  getFirebaseConfig
};