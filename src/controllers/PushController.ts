import { Request, Response } from "express";
import User from "../models/user";
import { sendFCMNotification } from "../utils/push";

export const saveFCMToken = async (req: Request, res: Response) => {
  try {
    const { fcmToken } = req.body;
    
    // Validate FCM token
    if (!fcmToken || typeof fcmToken !== 'string') {
      return res.status(400).json({ message: "Invalid FCM token" });
    }

    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);
    
    // Update user's FCM token
    user.set("fcmToken", fcmToken);
    await user.save();
    
    console.log(`FCM token saved for user: ${user.email}`);
    return res.status(201).json({ 
      ok: true, 
      message: "FCM token saved successfully" 
    });
  } catch (err) {
    console.error("Error saving FCM token:", err);
    return res.status(500).json({ message: "Failed to save FCM token" });
  }
};

// Legacy web-push subscription endpoints removed in favor of FCM-only

export const removeFCMToken = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);
    
    // Remove FCM token
    user.set("fcmToken", undefined);
    await user.save();
    
    console.log(`FCM token removed for user: ${user.email}`);
    return res.json({ 
      ok: true, 
      message: "FCM token removed successfully" 
    });
  } catch (err) {
    console.error("Error removing FCM token:", err);
    return res.status(500).json({ message: "Failed to remove FCM token" });
  }
};

// Legacy web-push unsubscribe removed

export const getFCMTokenStatus = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);
    
    const hasFCMToken = !!(user as any).fcmToken;
    
    return res.json({ 
      hasFCMToken,
      fcmToken: hasFCMToken ? (user as any).fcmToken : null
    });
  } catch (err) {
    console.error("Error getting FCM token status:", err);
    return res.status(500).json({ message: "Failed to get FCM token status" });
  }
};

// Legacy subscription status removed

export const sendTestNotification = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId);
    if (!user) return res.sendStatus(404);

    const fcmToken = (user as any).fcmToken;
    if (!fcmToken) {
      return res.status(400).json({ message: "User does not have an FCM token" });
    }

    await sendFCMNotification(fcmToken, {
      title: "Test Notification",
      body: "Your FCM notifications are working!",
      type: "status_update",
      data: { sentAt: Date.now() }
    });

    return res.json({ ok: true, message: "Test FCM notification sent" });
  } catch (err: any) {
    // If token is invalid/expired, remove it and instruct client to resubscribe
    if (err?.message === 'TOKEN_INVALID') {
      try {
        const user = await User.findById((req as any).userId);
        if (user) {
          user.set("fcmToken", undefined);
          await user.save();
        }
      } catch (cleanupError) {
        console.warn("Failed cleaning up invalid FCM token:", cleanupError);
      }
      return res.status(410).json({ message: "FCM token invalid. Please re-enable notifications." });
    }

    console.error("Error sending test notification:", err?.code || err?.message || err);
    return res.status(500).json({ message: "Failed to send test notification" });
  }
};

export const getFirebaseConfig = async (req: Request, res: Response) => {
  try {
    const config = {
      apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
      authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.FIREBASE_PROJECT_ID,
      storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.REACT_APP_FIREBASE_APP_ID,
      vapidKey: process.env.REACT_APP_FIREBASE_VAPID_KEY
    };
    
    // Validate that all required config values are present
    const missingFields = Object.entries(config)
      .filter(([key, value]) => !value)
      .map(([key]) => key);
    
    if (missingFields.length > 0) {
      console.warn(`Missing Firebase config fields: ${missingFields.join(', ')}`);
    }
    
    return res.json(config);
  } catch (err) {
    console.error("Error getting Firebase config:", err);
    return res.status(500).json({ message: "Failed to get Firebase config" });
  }
};

// Legacy VAPID endpoint removed

export default { 
  saveFCMToken,
  removeFCMToken,
  getFCMTokenStatus,
  sendTestNotification,
  getFirebaseConfig,
  
};

