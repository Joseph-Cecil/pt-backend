import { messaging } from './firebaseAdmin'; // ✅ Fixed: capital A
import { MulticastMessage } from 'firebase-admin/messaging';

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

export default {
  sendPush,
  sendPushToUsers
};
