import { messaging } from './firebaseAdmin';
import { MulticastMessage } from 'firebase-admin/messaging';
import Notification from '../models/Notification';
import mongoose from 'mongoose';

export interface PushNotificationPayload {
  title: string;
  body: string;
  orderId?: string;
  type: 'new_order' | 'status_update' | 'order_paid' | 'order_ready' | 'mobile_money' | 'gas' | 'wellness' | 'system';
  data?: Record<string, any>;
}

/**
 * Persist an in-app notification. Deliberately independent of FCM delivery:
 * a user with no device token still needs the record to show up in-app, and a
 * failed push must not cost them the notification.
 */
export const saveNotification = async (
  userId: mongoose.Types.ObjectId | string,
  payload: PushNotificationPayload
): Promise<void> => {
  try {
    // Map notification type to database type
    let notificationType: 'order' | 'delivery' | 'payment' | 'system' | 'mobile_money' | 'gas' | 'wellness';

    switch (payload.type) {
      case 'new_order':
      case 'order_ready':
        notificationType = 'order';
        break;
      case 'status_update':
        notificationType = 'delivery';
        break;
      case 'order_paid':
        notificationType = 'payment';
        break;
      case 'mobile_money':
        notificationType = 'mobile_money';
        break;
      case 'gas':
        notificationType = 'gas';
        break;
      case 'wellness':
        notificationType = 'wellness';
        break;
      default:
        notificationType = 'system';
    }

    const notification = new Notification({
      user: userId,
      title: payload.title,
      body: payload.body,
      type: notificationType,
      data: {
        orderId: payload.orderId,
        ...payload.data,
      },
      isRead: false,
    });

    await notification.save();
    console.log(`✅ Notification saved to database for user: ${userId}`);
  } catch (error) {
    console.error('❌ Failed to save notification to database:', error);
    // Don't throw - we don't want to fail FCM send if DB save fails
  }
};

/**
 * FCM requires every value in `data` to be a string — a number or boolean makes
 * messaging.send() throw, and the caller only ever saw it in a console line.
 */
const stringifyData = (payload: PushNotificationPayload): Record<string, string> => {
  const merged: Record<string, any> = {
    type: payload.type,
    orderId: payload.orderId || '',
    timestamp: Date.now().toString(),
    ...(payload.data || {}),
  };
  return Object.fromEntries(
    Object.entries(merged)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
};

/**
 * Deliver a push to one FCM token. Delivery only — persistence is
 * `saveNotification`, and `notifyUser` does both. Keeping the two apart is what
 * stops an in-app notification from silently depending on a device token.
 */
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
      data: stringifyData(payload),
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
  }
};

// Send notification to multiple FCM tokens
export const sendPushToUsers = async (
  users: any[],
  payload: PushNotificationPayload
): Promise<void> => {
  const fcmTokens = users
    .map((user: any) => user.fcmToken)
    .filter((token: any): token is string => token && typeof token === 'string');

  if (fcmTokens.length === 0) {
    console.warn("⚠️ No FCM tokens found in users array");
    console.warn(`   📊 Total users: ${users.length}`);
    console.warn(`   📊 Users with fcmToken: 0`);
    return;
  }

  // Save notifications to database for all users
  const savePromises = users
    .filter((user: any) => user._id)
    .map((user: any) => saveNotification(user._id, payload));

  await Promise.allSettled(savePromises);

  console.log(`📤 Sending to ${fcmTokens.length} users...`);

  try {
    const message: MulticastMessage = {
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: stringifyData(payload),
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
      response.responses.forEach((resp: any, idx: number) => {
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
        .filter((r: any) => r.success)
        .map((r: any) => r.messageId)
        .slice(0, 3); // Show first 3
      console.log(`   🆔 Sample Message IDs:`, successfulIds);
    }

  } catch (error: any) {
    console.error("❌ Failed to send multicast FCM notification:", error.message);
  }
};

/**
 * The normal way to notify one person: record it in-app, then try to deliver it
 * to their device. Either half can fail without taking the other down.
 */
export const notifyUser = async (
  user: any,
  payload: PushNotificationPayload
): Promise<void> => {
  if (!user) return;

  if (user._id) {
    await saveNotification(user._id, payload);
  }
  if (user.fcmToken) {
    await sendPush(user.fcmToken, payload);
  }
};

export default {
  sendPush,
  sendPushToUsers,
  notifyUser,
  saveNotification,
};