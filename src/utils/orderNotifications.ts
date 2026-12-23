import { notifyUser, sendPushToUsers } from './push';
import User from '../models/user';
import Restaurant from '../models/restaurant';
import { sendNewOrderEmail, sendOrderConfirmationEmail } from './emailServices';
import { sendAdminOrderAlert } from './adminOrderAlert';

const sendNotificationAndEmail = async (
    user: any,
    pushPayload: any,
    emailData: any
  ): Promise<void> => {
    const promises: Promise<any>[] = [];

    // notifyUser records the notification in-app and then attempts delivery.
    // This used to call sendPush directly without the user id, so nothing was
    // ever written to the Notification collection and the in-app list stayed
    // empty for everyone but superadmins.
    promises.push(
      notifyUser(user, pushPayload).catch(err => {
        console.error(`   ⚠️ Notify failed for ${user?.email}:`, err.message);
      })
    );

    // Send email notification if user has email
    if (user?.email) {
      promises.push(
        sendNewOrderEmail(user.email, emailData).catch(err => {
          console.error(`   ⚠️ Email failed for ${user.email}:`, err.message);
        })
      );
    }
  
    await Promise.allSettled(promises);
  };
  
  // Updated: Notification helper for regular restaurant orders
  export const sendNewOrderNotifications = async (order: any, restaurant: any) => {
    const notifications: Promise<void>[] = [];
    const orderNumber = order._id.toString().slice(-6);
  
    console.log(`\n📢 Sending notifications (Push + Email) for order #${orderNumber}...`);
  
    // 0. Confirm to the customer who placed the order.
    // They used to be the one party nobody told: no push, no email, no in-app
    // record — the first they heard was a status change, if they had a token.
    try {
      const customer = await User.findById(order.user);
      if (customer) {
        const subtotal = Number(order.totalAmount ?? 0);
        const deliveryFee = Number(order.deliveryFee ?? 0);
        const grandTotal =
          Number(order.grandTotal) > 0
            ? Number(order.grandTotal)
            : subtotal + deliveryFee + Number(order.serviceFee ?? 0);

        notifications.push(
          notifyUser(customer, {
            title: "✅ Order placed",
            body: `Order #${orderNumber} from ${restaurant.restaurantName} — GH₵${grandTotal.toFixed(2)}`,
            orderId: order._id.toString(),
            type: 'new_order',
            data: {
              restaurantName: restaurant.restaurantName,
              orderType: 'restaurant_order',
            },
          }).catch((e) => console.error("   ⚠️ Customer notify failed:", e?.message))
        );

        if (customer.email) {
          const d = (order.deliveryDetails || {}) as any;
          const address = [d.houseNumber, d.streetName, d.areaName].filter(Boolean).join(", ");
          notifications.push(
            sendOrderConfirmationEmail(customer.email, {
              orderNumber,
              orderId: order._id.toString(),
              customerName: d.name || customer.name || undefined,
              restaurantName: restaurant.restaurantName,
              items: (order.cartItems || []).map((i: any) => ({
                name: i.name,
                quantity: Number(i.quantity ?? 0),
                price: Number(i.price ?? 0),
              })),
              subtotal,
              deliveryFee,
              grandTotal,
              deliveryAddress: address || undefined,
            })
              .then(() => undefined)
              .catch((e) => console.error("   ⚠️ Customer confirmation email failed:", e?.message))
          );
        }
      }
    } catch (e) {
      console.error("   ❌ Failed to notify customer:", e);
    }

    // 1. Notify shop owner
    try {
      const restaurantPopulated = await Restaurant.findById(restaurant._id).populate("user");
      const shopUser = (restaurantPopulated as any)?.user;
      
      console.log(`   👤 Shop owner: ${shopUser?.email || 'unknown'}`);
      console.log(`   🔑 Has FCM token: ${!!shopUser?.fcmToken}`);
      console.log(`   📧 Has email: ${!!shopUser?.email}`);
      
      if (shopUser && (shopUser.fcmToken || shopUser.email)) {
        notifications.push(
          sendNotificationAndEmail(
            shopUser,
            // Push notification payload
            {
              title: "🎉 New Order Received!",
              body: `Order #${orderNumber} - ${order.cartItems?.length || 0} items - GH₵${order.totalAmount}`,
              orderId: order._id.toString(),
              type: 'new_order',
              data: { 
                restaurantName: restaurant.restaurantName,
                orderType: 'restaurant_order'
              }
            },
            // Email data
            {
              orderNumber,
              orderType: 'Restaurant Order',
              customerName: order.deliveryDetails?.name,
              restaurantName: restaurant.restaurantName,
              totalAmount: order.totalAmount,
              itemCount: order.cartItems?.length,
              deliveryLocation: order.deliveryDetails?.areaName,
              orderId: order._id.toString()
            }
          )
        );
      }
    } catch (e) {
      console.error("   ❌ Failed to notify shop owner:", e);
    }
  
    // 2. Notify delivery personnel
    if (order.deliveryPersonnel) {
      try {
        const deliveryUser = await User.findById(order.deliveryPersonnel);
        
        console.log(`   🚚 Delivery: ${deliveryUser?.email || 'unknown'}`);
        console.log(`   🔑 Has FCM token: ${!!deliveryUser?.fcmToken}`);
        console.log(`   📧 Has email: ${!!deliveryUser?.email}`);
        
        if (deliveryUser && (deliveryUser.fcmToken || deliveryUser.email)) {
          notifications.push(
            sendNotificationAndEmail(
              deliveryUser,
              {
                title: "🚚 New Delivery Assignment!",
                body: `Order #${orderNumber} from ${restaurant.restaurantName}`,
                orderId: order._id.toString(),
                type: 'new_order',
                data: { 
                  restaurantName: restaurant.restaurantName,
                  area: order.deliveryDetails?.areaName,
                  orderType: 'restaurant_order'
                }
              },
              {
                orderNumber,
                orderType: 'Delivery Assignment',
                customerName: order.deliveryDetails?.name,
                restaurantName: restaurant.restaurantName,
                totalAmount: order.totalAmount,
                deliveryLocation: order.deliveryDetails?.areaName,
                orderId: order._id.toString()
              }
            )
          );
        }
      } catch (e) {
        console.error("   ❌ Failed to notify delivery personnel:", e);
      }
    }
  
    // 3. Email the admin inbox (ADMIN_NOTIFY_EMAIL) so every order is seen at once.
    try {
      const d = (order.deliveryDetails || {}) as any;
      const address = [d.houseNumber, d.streetName, d.areaName].filter(Boolean).join(", ");
      const grandTotal =
        Number(order.grandTotal) > 0
          ? Number(order.grandTotal)
          : Number(order.totalAmount ?? 0) +
            Number(order.deliveryFee ?? 0) +
            Number(order.serviceFee ?? 0) +
            Number(order.tipGhs ?? 0);
      const fees = [
        Number(order.deliveryFee) > 0 ? `delivery GH₵${Number(order.deliveryFee).toFixed(2)}` : null,
        Number(order.serviceFee) > 0 ? `service GH₵${Number(order.serviceFee).toFixed(2)}` : null,
        Number(order.tipGhs) > 0 ? `rider tip GH₵${Number(order.tipGhs).toFixed(2)}` : null,
      ].filter(Boolean);
      notifications.push(
        sendAdminOrderAlert({
          kind: "shop",
          reference: `#${orderNumber}`,
          subtitle: restaurant.restaurantName,
          customer: { name: d.name, phone: d.phoneNumber },
          deliverTo: address || null,
          warning: order.awaitingPriceConfirmation
            ? "Custom items are still waiting for the shop to confirm their prices."
            : null,
          items: (order.cartItems || []).map((i: any) => ({
            quantity: Number(i.quantity ?? 1),
            name: i.name || "Item",
            amountGhs: Number(i.price ?? 0) * Number(i.quantity ?? 1),
          })),
          totalGhs: grandTotal,
          totalLabel: "Customer pays",
          totalNote: fees.length ? `Includes ${fees.join(", ")}` : undefined,
          placedAt: order.createdAt,
        }).then(() => undefined).catch((e) => console.error("   ⚠️ Admin alert email failed:", e?.message))
      );
    } catch (e) {
      console.error("   ❌ Admin alert failed:", e);
    }

  // 4. Notify all superadmins
    try {
      const superadmins = await User.find({ role: "superadmin" });
      
      console.log(`   👑 Superadmins found: ${superadmins.length}`);
      
      for (const admin of superadmins) {
        if (admin.fcmToken || admin.email) {
          notifications.push(
            sendNotificationAndEmail(
              admin,
              {
                title: "📊 New Restaurant Order!",
                body: `Order #${orderNumber} from ${restaurant.restaurantName} - GH₵${order.totalAmount}`,
                orderId: order._id.toString(),
                type: 'new_order',
                data: { 
                  restaurantName: restaurant.restaurantName,
                  totalAmount: order.totalAmount.toString(),
                  orderType: 'restaurant_order'
                }
              },
              {
                orderNumber,
                orderType: 'Restaurant Order',
                customerName: order.deliveryDetails?.name,
                restaurantName: restaurant.restaurantName,
                totalAmount: order.totalAmount,
                itemCount: order.cartItems?.length,
                deliveryLocation: order.deliveryDetails?.areaName,
                orderId: order._id.toString()
              }
            )
          );
        }
      }
    } catch (e) {
      console.error("   ❌ Failed to notify superadmins:", e);
    }

    try {
      const { notifyNewRestaurantOrderWhatsApp } = await import(
        "../services/whatsappStaffNotify"
      );
      await notifyNewRestaurantOrderWhatsApp(order, restaurant);
    } catch (e) {
      console.error("   ❌ WhatsApp new-order enqueue failed:", e);
    }
  
    const results = await Promise.allSettled(notifications);
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent (Push + Email)\n`);
  };
  
  // Static order notifications
  export const sendNewStaticOrderNotifications = async (staticOrder: any) => {
    const notifications: Promise<void>[] = [];
    const orderNumber = staticOrder._id.toString().slice(-6);
  
    console.log(`\n📢 Sending notifications (Push + Email) for static order #${orderNumber}...`);
  
    // Notify delivery personnel
    if (staticOrder.deliveryPersonnel) {
      try {
        const deliveryUser = await User.findById(staticOrder.deliveryPersonnel);
        
        if (deliveryUser && (deliveryUser.fcmToken || deliveryUser.email)) {
          notifications.push(
            sendNotificationAndEmail(
              deliveryUser,
              {
                title: "📦 New Static Order Assigned!",
                body: `Order #${orderNumber} - ${staticOrder.name} (${staticOrder.deliveryLocation})`,
                orderId: staticOrder._id.toString(),
                type: 'new_order',
                data: { 
                  customerName: staticOrder.name,
                  location: staticOrder.deliveryLocation,
                  orderType: 'static_order'
                }
              },
              {
                orderNumber,
                orderType: 'Static Order',
                customerName: staticOrder.name,
                deliveryLocation: staticOrder.deliveryLocation,
                orderId: staticOrder._id.toString(),
                notes: staticOrder.additionalInfo
              }
            )
          );
        }
      } catch (e) {
        console.error("   ❌ Failed to notify delivery personnel:", e);
      }
    }
  
    // Notify superadmins
    try {
      const superadmins = await User.find({ role: "superadmin" });
      
      for (const admin of superadmins) {
        if (admin.fcmToken || admin.email) {
          notifications.push(
            sendNotificationAndEmail(
              admin,
              {
                title: "📦 New Static Order!",
                body: `Order #${orderNumber} - ${staticOrder.name} to ${staticOrder.deliveryLocation}`,
                orderId: staticOrder._id.toString(),
                type: 'new_order',
                data: { 
                  customerName: staticOrder.name,
                  location: staticOrder.deliveryLocation,
                  orderType: 'static_order'
                }
              },
              {
                orderNumber,
                orderType: 'Static Order',
                customerName: staticOrder.name,
                deliveryLocation: staticOrder.deliveryLocation,
                orderId: staticOrder._id.toString(),
                notes: staticOrder.additionalInfo
              }
            )
          );
        }
      }
    } catch (e) {
      console.error("   ❌ Failed to notify superadmins:", e);
    }
  
    // Email the admin inbox the moment a buy-for-me request lands.
    notifications.push(
      sendAdminOrderAlert({
        kind: "static",
        reference: staticOrder.trackingId || `#${orderNumber}`,
        customer: { name: staticOrder.name, phone: staticOrder.phoneNumber },
        deliverTo: staticOrder.deliveryLocation || null,
        // The placeholder text stands in for a list only when media was sent.
        request: /^\((Voice note|Photo) —/.test(String(staticOrder.staticOrder || ""))
          ? null
          : staticOrder.staticOrder,
        notes: staticOrder.additionalInfo,
        details: staticOrder.promoCode ? [{ label: "Promo code", value: String(staticOrder.promoCode) }] : [],
        photos: staticOrder.photoUrls || [],
        voiceNoteUrl: staticOrder.voiceNoteUrl,
        placedAt: staticOrder.createdAt,
      }).then(() => undefined).catch((e) => console.error("   ⚠️ Admin alert email failed:", e?.message))
    );

    try {
      const { notifyNewServiceJobWhatsApp } = await import(
        "../services/whatsappStaffNotify"
      );
      await notifyNewServiceJobWhatsApp(staticOrder, "static");
    } catch (e) {
      console.error("   ❌ WhatsApp static new-order enqueue failed:", e);
    }

    const results = await Promise.allSettled(notifications);
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent (Push + Email)\n`);
  };
  
  // Mobile money request notifications
  export const sendNewMomoRequestNotifications = async (momoRequest: any) => {
    const notifications: Promise<void>[] = [];
    const requestNumber = momoRequest._id.toString().slice(-6);
  
    console.log(`\n📢 Sending notifications (Push + Email) for momo request #${requestNumber}...`);
  
    // Notify delivery personnel
    if (momoRequest.deliveryPersonnel) {
      try {
        const deliveryUser = await User.findById(momoRequest.deliveryPersonnel);
        
        if (deliveryUser && (deliveryUser.fcmToken || deliveryUser.email)) {
          notifications.push(
            sendNotificationAndEmail(
              deliveryUser,
              {
                title: "💰 New Mobile Money Request!",
                body: `Request #${requestNumber} - ${momoRequest.type.toUpperCase()} ${momoRequest.network} - GH₵${momoRequest.amount}`,
                orderId: momoRequest._id.toString(),
                type: 'new_order',
                data: { 
                  type: momoRequest.type,
                  network: momoRequest.network,
                  amount: momoRequest.amount.toString(),
                  orderType: 'momo_request'
                }
              },
              {
                orderNumber: requestNumber,
                orderType: `Mobile Money ${momoRequest.type.toUpperCase()}`,
                customerName: momoRequest.customerName,
                totalAmount: momoRequest.amount,
                deliveryLocation: momoRequest.areaName,
                orderId: momoRequest._id.toString(),
                notes: `${momoRequest.network} - ${momoRequest.phoneNumber}${momoRequest.notes ? ` | ${momoRequest.notes}` : ''}`
              }
            )
          );
        }
      } catch (e) {
        console.error("   ❌ Failed to notify delivery personnel:", e);
      }
    }
  
    // Notify superadmins
    try {
      const superadmins = await User.find({ role: "superadmin" });
      
      for (const admin of superadmins) {
        if (admin.fcmToken || admin.email) {
          notifications.push(
            sendNotificationAndEmail(
              admin,
              {
                title: "💰 New Mobile Money Request!",
                body: `Request #${requestNumber} - ${momoRequest.type.toUpperCase()} ${momoRequest.network} - GH₵${momoRequest.amount}`,
                orderId: momoRequest._id.toString(),
                type: 'new_order',
                data: { 
                  type: momoRequest.type,
                  network: momoRequest.network,
                  amount: momoRequest.amount.toString(),
                  orderType: 'momo_request'
                }
              },
              {
                orderNumber: requestNumber,
                orderType: `Mobile Money ${momoRequest.type.toUpperCase()}`,
                customerName: momoRequest.customerName,
                totalAmount: momoRequest.amount,
                deliveryLocation: momoRequest.areaName,
                orderId: momoRequest._id.toString(),
                notes: `${momoRequest.network} - ${momoRequest.phoneNumber}`
              }
            )
          );
        }
      }
    } catch (e) {
      console.error("   ❌ Failed to notify superadmins:", e);
    }
  
    // Email the admin inbox the moment a MoMo request lands.
    notifications.push(
      sendAdminOrderAlert({
        kind: "momo",
        reference: momoRequest.trackingId || `#${requestNumber}`,
        subtitle: `${String(momoRequest.type || "").toUpperCase()} · ${momoRequest.network || "—"}`,
        customer: { name: momoRequest.customerName, phone: momoRequest.phoneNumber },
        deliverTo:
          [momoRequest.houseNumber, momoRequest.streetName, momoRequest.areaName].filter(Boolean).join(", ") || null,
        notes: momoRequest.notes,
        totalGhs: Number(momoRequest.amount ?? 0),
        totalLabel: "Amount",
        totalNote: `Our fee: GH₵${Number(momoRequest.fee ?? 0).toFixed(2)}`,
        placedAt: momoRequest.createdAt,
      }).then(() => undefined).catch((e) => console.error("   ⚠️ Admin alert email failed:", e?.message))
    );

    try {
      const { notifyNewServiceJobWhatsApp } = await import(
        "../services/whatsappStaffNotify"
      );
      await notifyNewServiceJobWhatsApp(momoRequest, "momo");
    } catch (e) {
      console.error("   ❌ WhatsApp MoMo new-order enqueue failed:", e);
    }

    const results = await Promise.allSettled(notifications);
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent (Push + Email)\n`);
  };

// Status update notifications (for all order types)
export const sendStatusUpdateNotifications = async (
  order: any, 
  oldStatus: string, 
  orderType: 'restaurant_order' | 'static_order' | 'momo_request'
) => {
  const notifications: Promise<void>[] = [];
  const orderNumber = order._id.toString().slice(-6);

  console.log(`\n📢 Sending status update for order #${orderNumber}: ${oldStatus} → ${order.status}`);

  const statusMessages: Record<string, string> = {
    "preparing": "Your order is being prepared! 👨‍🍳",
    "readyForPickup": "Your order is ready for pickup! 🎉",
    "outForDelivery": "Your order is out for delivery! 🚚",
    "delivered": "Your order has been delivered! 📦",
    "paid": "Payment received! Thank you! 💳",
    "completed": "Request completed! ✅",
    "in_progress": "Request is in progress! 🔄",
    "cancelled": "Request has been cancelled! ❌"
  };

  const message = statusMessages[order.status] || `Status updated to: ${order.status}`;

  // Notify customer/requester
  if (order.user) {
    try {
      const customer = await User.findById(order.user);
      if (customer) {
        notifications.push(
          notifyUser(customer, {
            title: "📱 Order Status Update",
            body: message,
            orderId: order._id.toString(),
            type: 'status_update',
            data: {
              oldStatus,
              newStatus: order.status,
              orderType
            }
          })
        );
      }
    } catch (e) {
      console.error("   ❌ Failed to notify customer:", e);
    }
  }

  // Notify superadmins for important statuses
  if (["paid", "completed", "delivered"].includes(order.status)) {
    try {
      // Don't filter on fcmToken: admins without a device still need the
      // in-app record. sendPushToUsers saves for everyone and pushes to
      // whoever has a token.
      const superadmins = await User.find({ role: "superadmin" });
      
      if (superadmins.length > 0) {
        const amount = order.paidAmount || order.totalAmount || order.amount || 0;
        notifications.push(
          sendPushToUsers(superadmins, {
            title: order.status === "paid" ? "💰 Payment Received!" : "✅ Order Completed!",
            body: `Order #${orderNumber} - GH₵${amount}`,
            orderId: order._id.toString(),
            type: 'order_paid',
            data: { 
              amount: amount.toString(),
              orderType
            }
          })
        );
      }
    } catch (e) {
      console.error("   ❌ Failed to notify superadmins:", e);
    }
  }

  const results = await Promise.allSettled(notifications);
  const successful = results.filter(r => r.status === 'fulfilled').length;
  console.log(`\n📊 Status update summary: ${successful}/${notifications.length} sent\n`);

  // WhatsApp channel (queued until Meta templates are live)
  try {
    const { notifyOrderWhatsAppStatus, notifyMomoAssignedWhatsApp } =
      await import("../services/whatsappOrderHooks");
    const { notifyStaffOrderStatusWhatsApp } = await import(
      "../services/whatsappStaffNotify"
    );

    if (orderType === "restaurant_order" || orderType === "static_order") {
      await notifyOrderWhatsAppStatus(order, order.status);
      await notifyStaffOrderStatusWhatsApp(order, order.status, orderType);
    } else if (orderType === "momo_request") {
      if (order.status === "assigned") {
        await notifyMomoAssignedWhatsApp(order);
      }
      await notifyStaffOrderStatusWhatsApp(order, order.status, orderType);
    }
  } catch (e) {
    console.error("   ❌ WhatsApp status enqueue failed:", e);
  }
};