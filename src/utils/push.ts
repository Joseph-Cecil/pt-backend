import { messaging } from './firebaseAdmin'; // ✅ Fixed: capital A
import { MulticastMessage } from 'firebase-admin/messaging';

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

// Send notification to multiple FCM tokens
export const sendPushToUsers = async (
  users: any[], 
  payload: PushNotificationPayload
): Promise<void> => {
  const fcmTokens = users
    .map((user: any) => user.fcmToken) // ✅ Fixed: explicit any type
    .filter((token: any): token is string => token && typeof token === 'string'); // ✅ Fixed: type guard

  if (fcmTokens.length === 0) {
    console.warn("⚠️ No FCM tokens found in users array");
    console.warn(`   📊 Total users: ${users.length}`);
    console.warn(`   📊 Users with fcmToken: 0`);
    return;
  }

  console.log(`📤 Sending to ${fcmTokens.length} users...`);

  try {
    const message: MulticastMessage = {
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
      tokens: fcmTokens,
      android: {
        priority: 'high' as const,
        notification: {
          sound: 'default',
          channelId: 'orders'
        }
      },
      webpush: {
        notification: {
          icon: '/logo.jpg',
          badge: '/logo.jpg',
          requireInteraction: payload.type === 'new_order'
        }
      }
    };

    const response = await messaging.sendEachForMulticast(message);
    
    // ✅ Detailed success/failure report
    console.log(`\n📊 Bulk Notification Results:`);
    console.log(`   ✅ Success: ${response.successCount}/${fcmTokens.length}`);
    console.log(`   ❌ Failed: ${response.failureCount}/${fcmTokens.length}`);
    
    if (response.failureCount > 0) {
      console.log(`\n   ⚠️ Failures:`);
      response.responses.forEach((resp: any, idx: number) => { // ✅ Fixed: explicit types
        if (!resp.success) {
          console.log(`      • User ${idx + 1}: ${resp.error?.code || 'Unknown error'}`);
          console.log(`        Token: ${fcmTokens[idx].substring(0, 20)}...`);
        }
      });
    }
    
    // Log successful message IDs
    if (response.successCount > 0) {
      console.log(`\n   ✅ Successfully sent to ${response.successCount} device(s)`);
      const successfulIds = response.responses
        .filter((r: any) => r.success) // ✅ Fixed: explicit any type
        .map((r: any) => r.messageId) // ✅ Fixed: explicit any type
        .slice(0, 3); // Show first 3
      console.log(`   🆔 Sample Message IDs:`, successfulIds);
    }
    
  } catch (error: any) {
    console.error("❌ Failed to send multicast FCM notification:", error.message);
  }
};

export default webpush;

