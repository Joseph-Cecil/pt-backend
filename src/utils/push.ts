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

// Send notification to single FCM token
export const sendPush = async (
  fcmTokenOrSubscription: string | any, 
  payload: PushNotificationPayload
): Promise<void> => {
  // Handle both FCM tokens (new) and push subscriptions (old/legacy)
  let fcmToken: string | null = null;
  
  if (typeof fcmTokenOrSubscription === 'string') {
    fcmToken = fcmTokenOrSubscription;
  } else if (fcmTokenOrSubscription?.endpoint) {
    // Legacy push subscription - skip (we're using FCM now)
    console.warn("⚠️ Legacy push subscription detected, skipping. User needs to re-subscribe.");
    return;
  } else {
    console.warn("⚠️ Invalid token/subscription format:", typeof fcmTokenOrSubscription);
    return;
  }

  if (!fcmToken) {
    console.warn("⚠️ No FCM token provided");
    return;
  }

  try {
    const message = {
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        type: payload.type,
        orderId: payload.orderId || '',
        timestamp: Date.now().toString(),
        ...payload.data
      },
      token: fcmToken,
      android: {
        priority: 'high' as const,
        notification: {
          sound: 'default',
          channelId: 'orders',
          priority: 'high' as const
        }
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
            badge: 1
          }
        }
      },
      webpush: {
        notification: {
          icon: '/logo.jpg',
          badge: '/logo.jpg',
          requireInteraction: payload.type === 'new_order',
          tag: payload.orderId || payload.type,
          data: {
            url: payload.orderId ? `/orders/${payload.orderId}` : '/orders'
          }
        },
        fcmOptions: {
          link: payload.orderId ? `/orders/${payload.orderId}` : '/orders'
        }
      }
    };

    // ✅ Send and log the response
    const response = await messaging.send(message);
    
    // ✅ This confirms Firebase accepted the message
    console.log(`✅ FCM message sent successfully!`);
    console.log(`   📧 Title: ${payload.title}`);
    console.log(`   🎯 Token: ${fcmToken.substring(0, 20)}...`);
    console.log(`   🆔 Message ID: ${response}`);
    console.log(`   📱 Type: ${payload.type}`);
    
  } catch (error: any) {
    console.error("❌ Failed to send FCM notification:");
    console.error(`   📧 Title: ${payload.title}`);
    console.error(`   🎯 Token: ${fcmToken.substring(0, 20)}...`);
    console.error(`   ⚠️ Error Code: ${error.code}`);
    console.error(`   ⚠️ Error Message: ${error.message}`);
    
    // Handle invalid tokens
    if (error.code === 'messaging/invalid-registration-token' || 
        error.code === 'messaging/registration-token-not-registered') {
      console.log("🗑️ Invalid FCM token - user should re-subscribe");
      // TODO: Remove invalid token from user document
    }
    
    throw err;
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

export default {
  sendPush,
  sendPushToUsers
};
