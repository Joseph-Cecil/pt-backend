import webpush from "web-push";

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY as string;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY as string;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:admin@example.com";

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  orderId?: string;
  type: 'new_order' | 'status_update' | 'order_paid' | 'order_ready';
  data?: Record<string, any>;
}

export const sendPush = async (subscription: any, payload: PushNotificationPayload) => {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.warn("VAPID keys not configured, skipping push notification");
    return;
  }
  
  if (!subscription || !subscription.endpoint) {
    console.warn("Invalid subscription object, skipping push notification");
    return;
  }

  try {
    const notificationPayload = {
      ...payload,
      icon: '/logo.jpg',
      badge: '/logo.jpg',
      timestamp: Date.now(),
      requireInteraction: payload.type === 'new_order',
      actions: payload.type === 'new_order' ? [
        {
          action: 'view',
          title: 'View Order'
        }
      ] : undefined
    };

    await webpush.sendNotification(subscription, JSON.stringify(notificationPayload));
    console.log(`Push notification sent successfully: ${payload.title}`);
  } catch (err: any) {
    console.error("Failed to send push notification:", err);
    
    // If subscription is invalid, we should remove it
    if (err.statusCode === 410) {
      console.log("Subscription expired, should be removed from database");
      throw new Error("SUBSCRIPTION_EXPIRED");
    }
  }
};

// Helper function to send notifications to multiple users
export const sendPushToUsers = async (users: any[], payload: PushNotificationPayload) => {
  const promises = users
    .filter(user => user.pushSubscription)
    .map(user => sendPush(user.pushSubscription, payload));
  
  try {
    await Promise.allSettled(promises);
  } catch (error) {
    console.error("Error sending bulk push notifications:", error);
  }
};

export default webpush;

