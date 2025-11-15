import { sendPush, sendPushToUsers } from './push';
import User from '../models/user';
import Restaurant from '../models/restaurant';
import { sendNewOrderEmail } from './emailServices';

const sendNotificationAndEmail = async (
    user: any,
    pushPayload: any,
    emailData: any
  ): Promise<void> => {
    const promises: Promise<any>[] = [];
  
    // Send push notification if user has FCM token
    if (user?.fcmToken) {
      promises.push(
        sendPush(user.fcmToken, pushPayload).catch(err => {
          console.error(`   ⚠️ Push failed for ${user.email}:`, err.message);
        })
      );
    }
  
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
  
    // 3. Notify all superadmins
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
  
    const results = await Promise.allSettled(notifications);
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent (Push + Email)\n`);
  };

// // Notification helper for regular restaurant orders
// export const sendNewOrderNotifications = async (order: any, restaurant: any) => {
//   const notifications: Promise<void>[] = [];
//   const orderNumber = order._id.toString().slice(-6);

//   console.log(`\n📢 Sending notifications for order #${orderNumber}...`);

//   // 1. Notify shop owner
//   try {
//     const restaurantPopulated = await Restaurant.findById(restaurant._id).populate("user");
//     const shopUser = (restaurantPopulated as any)?.user;
    
//     console.log(`   👤 Shop owner: ${shopUser?.email || 'unknown'}`);
//     console.log(`   🔑 Has FCM token: ${!!shopUser?.fcmToken}`);
    
//     if (shopUser?.fcmToken) {
//       notifications.push(
//         sendPush(shopUser.fcmToken, {
//           title: "🎉 New Order Received!",
//           body: `Order #${orderNumber} - ${order.cartItems?.length || 0} items - GH₵${order.totalAmount}`,
//           orderId: order._id.toString(),
//           type: 'new_order',
//           data: { 
//             restaurantName: restaurant.restaurantName,
//             orderType: 'restaurant_order'
//           }
//         })
//       );
//     } else {
//       console.log(`   ⚠️ Shop owner has no FCM token - notification skipped`);
//     }
//   } catch (e) {
//     console.error("   ❌ Failed to notify shop owner:", e);
//   }

//   // 2. Notify delivery personnel if assigned
//   if (order.deliveryPersonnel) {
//     try {
//       const deliveryUser = await User.findById(order.deliveryPersonnel);
      
//       console.log(`   🚚 Delivery: ${deliveryUser?.email || 'unknown'}`);
//       console.log(`   🔑 Has FCM token: ${!!deliveryUser?.fcmToken}`);
      
//       if (deliveryUser?.fcmToken) {
//         notifications.push(
//           sendPush(deliveryUser.fcmToken, {
//             title: "🚚 New Delivery Assignment!",
//             body: `Order #${orderNumber} from ${restaurant.restaurantName}`,
//             orderId: order._id.toString(),
//             type: 'new_order',
//             data: { 
//               restaurantName: restaurant.restaurantName,
//               area: order.deliveryDetails?.areaName,
//               orderType: 'restaurant_order'
//             }
//           })
//         );
//       } else {
//         console.log(`   ⚠️ Delivery personnel has no FCM token - notification skipped`);
//       }
//     } catch (e) {
//       console.error("   ❌ Failed to notify delivery personnel:", e);
//     }
//   } else {
//     console.log(`   ⚠️ No delivery personnel assigned yet`);
//   }

//   // 3. Notify all superadmins
//   try {
//     const superadmins = await User.find({ 
//       role: "superadmin",
//       fcmToken: { $exists: true, $ne: null }
//     });
    
//     console.log(`   👑 Superadmins with FCM tokens: ${superadmins.length}`);
    
//     if (superadmins.length > 0) {
//       notifications.push(
//         sendPushToUsers(superadmins, {
//           title: "📊 New Restaurant Order!",
//           body: `Order #${orderNumber} from ${restaurant.restaurantName} - GH₵${order.totalAmount}`,
//           orderId: order._id.toString(),
//           type: 'new_order',
//           data: { 
//             restaurantName: restaurant.restaurantName,
//             totalAmount: order.totalAmount.toString(),
//             orderType: 'restaurant_order'
//           }
//         })
//       );
//     } else {
//       console.log(`   ⚠️ No superadmins with FCM tokens found`);
//     }
//   } catch (e) {
//     console.error("   ❌ Failed to notify superadmins:", e);
//   }

//   const results = await Promise.allSettled(notifications);
//   const successful = results.filter(r => r.status === 'fulfilled').length;
//   console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent\n`);
// };

// // Notification helper for static orders
// export const sendNewStaticOrderNotifications = async (staticOrder: any) => {
//   const notifications: Promise<void>[] = [];
//   const orderNumber = staticOrder._id.toString().slice(-6);

//   console.log(`\n📢 Sending notifications for static order #${orderNumber}...`);

//   // 1. Notify delivery personnel if assigned
//   if (staticOrder.deliveryPersonnel) {
//     try {
//       const deliveryUser = await User.findById(staticOrder.deliveryPersonnel);
      
//       console.log(`   🚚 Delivery: ${deliveryUser?.email || 'unknown'}`);
//       console.log(`   🔑 Has FCM token: ${!!deliveryUser?.fcmToken}`);
      
//       if (deliveryUser?.fcmToken) {
//         notifications.push(
//           sendPush(deliveryUser.fcmToken, {
//             title: "📦 New Static Order Assigned!",
//             body: `Order #${orderNumber} - ${staticOrder.name} (${staticOrder.deliveryLocation})`,
//             orderId: staticOrder._id.toString(),
//             type: 'new_order',
//             data: { 
//               customerName: staticOrder.name,
//               location: staticOrder.deliveryLocation,
//               phone: staticOrder.phoneNumber,
//               orderType: 'static_order'
//             }
//           })
//         );
//       } else {
//         console.log(`   ⚠️ Delivery personnel has no FCM token`);
//       }
//     } catch (e) {
//       console.error("   ❌ Failed to notify delivery personnel:", e);
//     }
//   } else {
//     console.log(`   ⚠️ No delivery personnel assigned yet`);
//   }

//   // 2. Notify all superadmins
//   try {
//     const superadmins = await User.find({ 
//       role: "superadmin",
//       fcmToken: { $exists: true, $ne: null }
//     });
    
//     console.log(`   👑 Superadmins with FCM tokens: ${superadmins.length}`);
    
//     if (superadmins.length > 0) {
//       notifications.push(
//         sendPushToUsers(superadmins, {
//           title: "📦 New Static Order!",
//           body: `Order #${orderNumber} - ${staticOrder.name} to ${staticOrder.deliveryLocation}`,
//           orderId: staticOrder._id.toString(),
//           type: 'new_order',
//           data: { 
//             customerName: staticOrder.name,
//             location: staticOrder.deliveryLocation,
//             orderType: 'static_order'
//           }
//         })
//       );
//     } else {
//       console.log(`   ⚠️ No superadmins with FCM tokens`);
//     }
//   } catch (e) {
//     console.error("   ❌ Failed to notify superadmins:", e);
//   }

//   const results = await Promise.allSettled(notifications);
//   const successful = results.filter(r => r.status === 'fulfilled').length;
//   console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent\n`);
// };

// // Notification helper for mobile money requests
// export const sendNewMomoRequestNotifications = async (momoRequest: any) => {
//   const notifications: Promise<void>[] = [];
//   const requestNumber = momoRequest._id.toString().slice(-6);

//   console.log(`\n📢 Sending notifications for momo request #${requestNumber}...`);

//   // 1. Notify delivery personnel if assigned
//   if (momoRequest.deliveryPersonnel) {
//     try {
//       const deliveryUser = await User.findById(momoRequest.deliveryPersonnel);
      
//       console.log(`   🚚 Delivery: ${deliveryUser?.email || 'unknown'}`);
//       console.log(`   🔑 Has FCM token: ${!!deliveryUser?.fcmToken}`);
      
//       if (deliveryUser?.fcmToken) {
//         notifications.push(
//           sendPush(deliveryUser.fcmToken, {
//             title: "💰 New Mobile Money Request!",
//             body: `Request #${requestNumber} - ${momoRequest.type.toUpperCase()} ${momoRequest.network} - GH₵${momoRequest.amount}`,
//             orderId: momoRequest._id.toString(),
//             type: 'new_order',
//             data: { 
//               customerName: momoRequest.customerName,
//               type: momoRequest.type,
//               network: momoRequest.network,
//               amount: momoRequest.amount.toString(),
//               area: momoRequest.areaName,
//               orderType: 'momo_request'
//             }
//           })
//         );
//       } else {
//         console.log(`   ⚠️ Delivery personnel has no FCM token`);
//       }
//     } catch (e) {
//       console.error("   ❌ Failed to notify delivery personnel:", e);
//     }
//   }

//   // 2. Notify all superadmins
//   try {
//     const superadmins = await User.find({ 
//       role: "superadmin",
//       fcmToken: { $exists: true, $ne: null }
//     });
    
//     console.log(`   👑 Superadmins with FCM tokens: ${superadmins.length}`);
    
//     if (superadmins.length > 0) {
//       notifications.push(
//         sendPushToUsers(superadmins, {
//           title: "💰 New Mobile Money Request!",
//           body: `Request #${requestNumber} - ${momoRequest.type.toUpperCase()} ${momoRequest.network} - GH₵${momoRequest.amount}`,
//           orderId: momoRequest._id.toString(),
//           type: 'new_order',
//           data: { 
//             customerName: momoRequest.customerName,
//             type: momoRequest.type,
//             network: momoRequest.network,
//             amount: momoRequest.amount.toString(),
//             fee: momoRequest.fee.toString(),
//             orderType: 'momo_request'
//           }
//         })
//       );
//     } else {
//       console.log(`   ⚠️ No superadmins with FCM tokens`);
//     }
//   } catch (e) {
//     console.error("   ❌ Failed to notify superadmins:", e);
//   }

//   const results = await Promise.allSettled(notifications);
//   const successful = results.filter(r => r.status === 'fulfilled').length;
//   console.log(`\n📊 Notification summary: ${successful}/${notifications.length} sent\n`);
// };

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
      if (customer?.fcmToken) {
        notifications.push(
          sendPush(customer.fcmToken, {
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
      const superadmins = await User.find({ 
        role: "superadmin",
        fcmToken: { $exists: true, $ne: null }
      });
      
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
};