import admin from 'firebase-admin';

// Initialize Firebase Admin SDK directly here
if (!admin.apps.length) {
  try {
    // Option 1: Full service account JSON
    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

    // Option 2: Individual credentials (Render-style): project id, client email, private key
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    let privateKey = process.env.FIREBASE_PRIVATE_KEY;

    if (serviceAccountJson) {
      const parsed = JSON.parse(serviceAccountJson);
      admin.initializeApp({
        credential: admin.credential.cert(parsed as admin.ServiceAccount),
      });
    } else if (projectId && clientEmail && privateKey) {
      // Handle escaped newlines in env vars
      privateKey = privateKey.replace(/\\n/g, "\n");
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail,
          privateKey,
        } as admin.ServiceAccount),
      });
    } else {
      // Fallback to ADC if available
      admin.initializeApp();
    }
  } catch (e) {
    // Last resort fallback
    if (!admin.apps.length) {
      admin.initializeApp();
    }
  }
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  orderId?: string;
  type: 'new_order' | 'status_update' | 'order_paid' | 'order_ready';
  data?: Record<string, any>;
}

export interface FCMTokenPayload {
  token: string;
  title: string;
  body: string;
  orderId?: string;
  type: 'new_order' | 'status_update' | 'order_paid' | 'order_ready';
  data?: Record<string, any>;
}

// Send FCM notification to a single token
export const sendFCMNotification = async (fcmToken: string, payload: PushNotificationPayload) => {
  if (!fcmToken) {
    console.warn("FCM token not provided, skipping push notification");
    return;
  }

  try {
    const message: admin.messaging.Message = {
      token: fcmToken,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        type: payload.type,
        orderId: payload.orderId || '',
        ...payload.data,
        timestamp: Date.now().toString(),
      },
      android: {
        notification: {
          icon: 'ic_notification',
          color: '#FF6B35',
          priority: 'high' as const,
          channelId: 'ago_deliver_notifications',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
        },
      },
      webpush: {
        notification: {
          icon: '/logo.jpg',
          badge: '/logo.jpg',
          requireInteraction: payload.type === 'new_order',
          actions: payload.type === 'new_order' ? [
            {
              action: 'view',
              title: 'View Order',
              icon: '/logo.jpg'
            },
            {
              action: 'dismiss',
              title: 'Dismiss'
            }
          ] : undefined,
        },
        fcmOptions: {
          link: payload.orderId ? `/orders/${payload.orderId}` : '/',
        },
      },
    };

    const response = await admin.messaging().send(message);
    console.log(`✅ FCM notification sent successfully: ${payload.title} (${response})`);
    return response;
  } catch (err: any) {
    console.error("❌ Failed to send FCM notification:", err);
    
    // Handle invalid tokens
    if (err.code === 'messaging/invalid-registration-token' || 
        err.code === 'messaging/registration-token-not-registered') {
      console.log("FCM token is invalid or not registered, should be removed from database");
      throw new Error("TOKEN_INVALID");
    }
    
    throw err;
  }
};

// Legacy function for backward compatibility (now uses FCM)
export const sendPush = async (fcmToken: string, payload: PushNotificationPayload) => {
  return sendFCMNotification(fcmToken, payload);
};

// Helper function to send notifications to multiple users
export const sendPushToUsers = async (users: any[], payload: PushNotificationPayload) => {
  const fcmTokens = users
    .filter(user => user.fcmToken)
    .map(user => user.fcmToken);
  
  if (fcmTokens.length === 0) {
    console.log("No FCM tokens found for bulk notification");
    return;
  }

  try {
    const message: admin.messaging.MulticastMessage = {
      tokens: fcmTokens,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        type: payload.type,
        orderId: payload.orderId || '',
        ...payload.data,
        timestamp: Date.now().toString(),
      },
      android: {
        notification: {
          icon: 'ic_notification',
          color: '#FF6B35',
          priority: 'high' as const,
          channelId: 'ago_deliver_notifications',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
        },
      },
      webpush: {
        notification: {
          icon: '/logo.jpg',
          badge: '/logo.jpg',
          requireInteraction: payload.type === 'new_order',
          actions: payload.type === 'new_order' ? [
            {
              action: 'view',
              title: 'View Order',
              icon: '/logo.jpg'
            },
            {
              action: 'dismiss',
              title: 'Dismiss'
            }
          ] : undefined,
        },
        fcmOptions: {
          link: payload.orderId ? `/orders/${payload.orderId}` : '/',
        },
      },
    };

    const response = await admin.messaging().sendEachForMulticast(message);
    console.log(`✅ FCM multicast notification sent: ${response.successCount} successful, ${response.failureCount} failed`);

    if (response.failureCount > 0) {
      response.responses.forEach((resp: admin.messaging.SendResponse, idx: number) => {
        if (!resp.success && resp.error) {
          console.error(`Failed to send to token ${fcmTokens[idx]}:`, resp.error);
          if (
            (resp.error as any).code === 'messaging/invalid-registration-token' ||
            (resp.error as any).code === 'messaging/registration-token-not-registered'
          ) {
            console.log(`Token ${fcmTokens[idx]} is invalid and should be removed`);
          }
        }
      });
    }

    return response;
  } catch (error) {
    console.error("Error sending bulk FCM notifications:", error);
    throw error;
  }
};

export default admin;

