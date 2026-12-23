import { Resend } from 'resend';
import { buildPasswordResetEmail, PasswordResetEmailData } from './passwordResetEmail';

// Initialize Resend
const resend = new Resend(process.env.RESEND_API_KEY);

// Redirect emails only when NODE_ENV is explicitly "test" — never in development or production
const IS_TESTING = process.env.NODE_ENV === 'test';
const TEST_EMAIL = process.env.TEST_EMAIL || 'jodoi084@gmail.com';

// Email configuration
const FROM_EMAIL = process.env.FROM_EMAIL || 'onboarding@resend.dev';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://agodeliver.onrender.com';

// Types
export interface EmailNotificationPayload {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  /** Files Resend downloads from `path` and attaches (40 MB per email max). */
  attachments?: { filename: string; path: string }[];
}

export interface OrderEmailData {
  orderNumber: string;
  orderType: string;
  customerName?: string;
  restaurantName?: string;
  totalAmount?: number;
  itemCount?: number;
  deliveryLocation?: string;
  orderId: string;
  notes?: string;
}

export interface StatusUpdateEmailData {
  orderNumber: string;
  oldStatus: string;
  newStatus: string;
  orderId: string;
  customerName?: string;
}


export interface OrderConfirmationEmailData {
  orderNumber: string;
  orderId: string;
  customerName?: string;
  restaurantName?: string;
  items: { name: string; quantity: number; price: number }[];
  subtotal: number;
  deliveryFee: number;
  grandTotal: number;
  deliveryAddress?: string;
}

// Main send email function
export const sendEmail = async (payload: EmailNotificationPayload) => {
  try {
    // In testing mode, override recipient
    let recipientEmail = payload.to;
    if (IS_TESTING) {
      recipientEmail = TEST_EMAIL;
      console.log(`\n📧 [TESTING MODE] Redirecting email from ${payload.to} to ${TEST_EMAIL}`);
    }

    console.log(`📧 Sending email via Resend...`);
    console.log(`   From: ${FROM_EMAIL}`);
    console.log(`   To: ${recipientEmail}`);
    console.log(`   Subject: ${payload.subject}`);

    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: Array.isArray(recipientEmail) ? recipientEmail : [recipientEmail],
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      ...(payload.attachments?.length ? { attachments: payload.attachments } : {}),
    });

    if (error) {
      console.error('❌ Resend error:', error);
      throw error;
    }

    console.log('✅ Email sent successfully!');
    console.log(`   Message ID: ${data?.id}\n`);
    
    return data;

  } catch (error: any) {
    console.error('❌ Failed to send email:', error);
    throw error;
  }
};
// ✅ REDESIGNED: Email template for new order - Scannable at a glance
export const sendNewOrderEmail = async (
  to: string | string[],
  orderData: OrderEmailData
) => {
  // Order type colors
  const orderTypeColors: Record<string, string> = {
    'Restaurant Order': '#8b5cf6',
    'Static Order': '#3b82f6',
    'Delivery Assignment': '#10b981',
    'Mobile Money': '#f59e0b'
  };
  
  const orderColor = orderTypeColors[orderData.orderType] || '#6366f1';
  
  const subject = `🔔 New Order #${orderData.orderNumber} - ${orderData.customerName || 'Customer'}`;
  
  // Testing note
  const testingNote = IS_TESTING ? `
    <div style="background-color: #fef3c7; border: 2px dashed #f59e0b; padding: 12px; margin-bottom: 20px; border-radius: 8px; text-align: center;">
      <p style="margin: 0; color: #92400e; font-size: 13px; font-weight: 600;">
        ⚠️ TESTING MODE - Originally for: ${Array.isArray(to) ? to.join(', ') : to}
      </p>
    </div>
  ` : '';
  
  const html = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta http-equiv="X-UA-Compatible" content="IE=edge">
        <title>${subject}</title>
        <!--[if mso]>
        <style type="text/css">
          body, table, td { font-family: Arial, sans-serif !important; }
        </style>
        <![endif]-->
      </head>
      <body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f3f4f6; padding: 20px 0;">
          <tr>
            <td align="center">
              
              <!-- Main Container -->
              <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1); max-width: 600px;">
                
                <!-- Header with gradient -->
                <tr>
                  <td style="background: linear-gradient(135deg, ${orderColor} 0%, ${orderColor}dd 100%); padding: 30px 40px; text-align: center;">
                    <h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700; text-shadow: 0 2px 4px rgba(0,0,0,0.2);">
                      🔔 New Order Alert
                    </h1>
                    <p style="margin: 8px 0 0 0; color: rgba(255,255,255,0.95); font-size: 16px; font-weight: 500;">
                      ${orderData.orderType}
                    </p>
                  </td>
                </tr>
                
                <!-- Content -->
                <tr>
                  <td style="padding: 40px;">
                    
                    ${testingNote}
                    
                    <!-- 🎯 KEY INFO CARDS - Most Important Info at a Glance -->
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 30px;">
                      <tr>
                        <!-- Customer Card -->
                        <td style="width: 50%; padding-right: 10px;">
                          <div style="background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border-left: 4px solid #3b82f6; border-radius: 8px; padding: 20px;">
                            <p style="margin: 0 0 8px 0; font-size: 12px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Customer</p>
                            <p style="margin: 0; font-size: 20px; color: #111827; font-weight: 700; line-height: 1.3;">
                              ${orderData.customerName || 'Not specified'}
                            </p>
                          </div>
                        </td>
                        
                        <!-- Location Card -->
                        <td style="width: 50%; padding-left: 10px;">
                          <div style="background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%); border-left: 4px solid #f59e0b; border-radius: 8px; padding: 20px;">
                            <p style="margin: 0 0 8px 0; font-size: 12px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">📍 Location</p>
                            <p style="margin: 0; font-size: 20px; color: #111827; font-weight: 700; line-height: 1.3;">
                              ${orderData.deliveryLocation || 'Not specified'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    </table>
                    
                    ${orderData.restaurantName ? `
                    <!-- Restaurant Card (if applicable) -->
                    <div style="background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border-left: 4px solid #10b981; border-radius: 8px; padding: 20px; margin-bottom: 30px;">
                      <p style="margin: 0 0 8px 0; font-size: 12px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">🍽️ Restaurant</p>
                      <p style="margin: 0; font-size: 20px; color: #111827; font-weight: 700;">
                        ${orderData.restaurantName}
                      </p>
                    </div>
                    ` : ''}
                    
                    <!-- Order Summary Box -->
                    <div style="background-color: #f9fafb; border: 2px solid #e5e7eb; border-radius: 10px; padding: 25px; margin-bottom: 30px;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        
                        <!-- Order Number -->
                        <tr>
                          <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                            <table role="presentation" width="100%">
                              <tr>
                                <td style="font-size: 14px; color: #6b7280; font-weight: 600;">
                                  📋 Order Number
                                </td>
                                <td align="right" style="font-size: 16px; color: #111827; font-weight: 700;">
                                  #${orderData.orderNumber}
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                        
                        ${orderData.itemCount ? `
                        <!-- Item Count -->
                        <tr>
                          <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                            <table role="presentation" width="100%">
                              <tr>
                                <td style="font-size: 14px; color: #6b7280; font-weight: 600;">
                                  📦 Items
                                </td>
                                <td align="right" style="font-size: 16px; color: #111827; font-weight: 700;">
                                  ${orderData.itemCount} item${orderData.itemCount > 1 ? 's' : ''}
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                        ` : ''}
                        
                        ${orderData.totalAmount ? `
                        <!-- Total Amount -->
                        <tr>
                          <td style="padding: 12px 0;">
                            <table role="presentation" width="100%">
                              <tr>
                                <td style="font-size: 14px; color: #6b7280; font-weight: 600;">
                                  💰 Total Amount
                                </td>
                                <td align="right" style="font-size: 24px; color: #10b981; font-weight: 800;">
                                  GH₵${orderData.totalAmount.toFixed(2)}
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                        ` : ''}
                        
                      </table>
                    </div>
                    
                    ${orderData.notes ? `
                    <!-- Notes Section -->
                    <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; border-radius: 8px; padding: 20px; margin-bottom: 30px;">
                      <p style="margin: 0 0 8px 0; font-size: 12px; color: #92400e; font-weight: 600; text-transform: uppercase;">📝 Special Notes</p>
                      <p style="margin: 0; font-size: 15px; color: #78350f; line-height: 1.6;">
                        ${orderData.notes}
                      </p>
                    </div>
                    ` : ''}
                    
                    <!-- CTA Button -->
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 30px 0;">
                      <tr>
                        <td align="center">
                          <a href="${FRONTEND_URL}/orders/${orderData.orderId}" 
                             style="display: inline-block; background: linear-gradient(135deg, ${orderColor} 0%, ${orderColor}dd 100%); color: #ffffff; text-decoration: none; padding: 18px 50px; border-radius: 50px; font-weight: 700; font-size: 16px; box-shadow: 0 4px 12px ${orderColor}40; text-align: center;">
                            View Full Order Details →
                          </a>
                        </td>
                      </tr>
                    </table>
                    
                    <!-- Quick Info -->
                    <div style="background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%); border-radius: 8px; padding: 20px; text-align: center;">
                      <p style="margin: 0; color: #1e40af; font-size: 14px; line-height: 1.6;">
                        💡 <strong>Quick Tip:</strong> Click the button above to manage this order, update status, and view all details.
                      </p>
                    </div>
                    
                  </td>
                </tr>
                
                <!-- Footer -->
                <tr>
                  <td style="background-color: #f9fafb; padding: 30px 40px; text-align: center; border-top: 1px solid #e5e7eb;">
                    <p style="margin: 0 0 10px 0; color: #111827; font-size: 16px; font-weight: 700;">
                      AGO Deliver
                    </p>
                    <p style="margin: 0 0 5px 0; color: #6b7280; font-size: 13px;">
                      Order Management System
                    </p>
                    <p style="margin: 0 0 15px 0; color: #9ca3af; font-size: 12px;">
                      This is an automated notification. Please do not reply.
                    </p>
                    <p style="margin: 0; color: #6b7280; font-size: 13px;">
                      Need help? <a href="mailto:support@agodeliver.com" style="color: ${orderColor}; text-decoration: none; font-weight: 600;">Contact Support</a>
                    </p>
                  </td>
                </tr>
                
              </table>
              
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  const text = `
${IS_TESTING ? `[TESTING MODE] Original recipient: ${Array.isArray(to) ? to.join(', ') : to}\n\n` : ''}
🔔 NEW ORDER ALERT
${orderData.orderType}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━

👤 CUSTOMER: ${orderData.customerName || 'Not specified'}
📍 LOCATION: ${orderData.deliveryLocation || 'Not specified'}
${orderData.restaurantName ? `🍽️ RESTAURANT: ${orderData.restaurantName}` : ''}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━

ORDER DETAILS:
📋 Order #${orderData.orderNumber}
${orderData.itemCount ? `📦 Items: ${orderData.itemCount}` : ''}
${orderData.totalAmount ? `💰 Total: GH₵${orderData.totalAmount.toFixed(2)}` : ''}
${orderData.notes ? `📝 Notes: ${orderData.notes}` : ''}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━

👉 View full order: ${FRONTEND_URL}/orders/${orderData.orderId}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
AGO Deliver - Order Management System
Need help? support@agodeliver.com
  `;

  return sendEmail({ to, subject, html, text });
};

// Status update email (keep similar design pattern)
export const sendOrderStatusEmail = async (
  to: string,
  statusData: StatusUpdateEmailData
) => {
  const statusMessages: Record<string, { emoji: string; message: string; color: string }> = {
    "preparing": { 
      emoji: "👨‍🍳", 
      message: "Your order is being prepared", 
      color: "#f59e0b" 
    },
    "readyForPickup": { 
      emoji: "🎉", 
      message: "Your order is ready for pickup", 
      color: "#10b981" 
    },
    "outForDelivery": { 
      emoji: "🚚", 
      message: "Your order is out for delivery", 
      color: "#3b82f6" 
    },
    "delivered": { 
      emoji: "📦", 
      message: "Your order has been delivered", 
      color: "#059669" 
    },
    "paid": { 
      emoji: "💳", 
      message: "Payment received - Thank you!", 
      color: "#8b5cf6" 
    },
    "completed": { 
      emoji: "✅", 
      message: "Order completed", 
      color: "#059669" 
    }
  };

  const statusInfo = statusMessages[statusData.newStatus] || { 
    emoji: "📱", 
    message: `Status updated to: ${statusData.newStatus}`, 
    color: "#6b7280" 
  };

  const subject = `${statusInfo.emoji} Order #${statusData.orderNumber} - ${statusInfo.message}`;
  
  const html = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${subject}</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f3f4f6; padding: 20px 0;">
          <tr>
            <td align="center">
              
              <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1); max-width: 600px;">
                
                <!-- Header -->
                <tr>
                  <td style="background-color: ${statusInfo.color}; padding: 40px; text-align: center;">
                    <h1 style="margin: 0; color: #ffffff; font-size: 48px;">
                      ${statusInfo.emoji}
                    </h1>
                    <h2 style="margin: 15px 0 0 0; color: #ffffff; font-size: 24px; font-weight: 700;">
                      Order Status Update
                    </h2>
                  </td>
                </tr>
                
                <!-- Content -->
                <tr>
                  <td style="padding: 50px 40px; text-align: center;">
                    
                    <p style="margin: 0 0 10px 0; font-size: 14px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">
                      Order Number
                    </p>
                    <p style="margin: 0 0 30px 0; font-size: 32px; color: #111827; font-weight: 800;">
                      #${statusData.orderNumber}
                    </p>
                    
                    <div style="background: linear-gradient(135deg, ${statusInfo.color}15 0%, ${statusInfo.color}25 100%); border: 2px solid ${statusInfo.color}; border-radius: 50px; padding: 20px 40px; display: inline-block; margin-bottom: 30px;">
                      <p style="margin: 0; color: ${statusInfo.color}; font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
                        ${statusData.newStatus.replace(/([A-Z])/g, ' $1').trim()}
                      </p>
                    </div>
                    
                    <p style="margin: 0 0 40px 0; font-size: 18px; color: #374151; line-height: 1.6;">
                      ${statusInfo.message}
                    </p>
                    
                    <a href="${FRONTEND_URL}/orders/${statusData.orderId}" 
                       style="display: inline-block; background-color: ${statusInfo.color}; color: #ffffff; text-decoration: none; padding: 18px 50px; border-radius: 50px; font-weight: 700; font-size: 16px; box-shadow: 0 4px 12px ${statusInfo.color}40;">
                      Track Your Order →
                    </a>
                    
                  </td>
                </tr>
                
                <!-- Footer -->
                <tr>
                  <td style="background-color: #f9fafb; padding: 30px 40px; text-align: center; border-top: 1px solid #e5e7eb;">
                    <p style="margin: 0 0 5px 0; color: #111827; font-size: 16px; font-weight: 700;">
                      AGO Deliver
                    </p>
                    <p style="margin: 0; color: #6b7280; font-size: 13px;">
                      Need help? <a href="mailto:support@agodeliver.com" style="color: ${statusInfo.color}; text-decoration: none;">Contact Support</a>
                    </p>
                  </td>
                </tr>
                
              </table>
              
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  const text = `
${statusInfo.emoji} ORDER STATUS UPDATE

Order #${statusData.orderNumber}

Status: ${statusData.newStatus.toUpperCase()}
${statusInfo.message}

Track your order: ${FRONTEND_URL}/orders/${statusData.orderId}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
AGO Deliver - Order Management System
Need help? support@agodeliver.com
  `;

  return sendEmail({ to, subject, html, text });
};


/**
 * Customer-facing order confirmation.
 *
 * Distinct from sendNewOrderEmail, which is a staff alert ("New Order Alert",
 * subject line naming the customer) and reads wrongly when sent to the person
 * who placed the order. This one is a receipt: what they bought, what it costs
 * including the delivery fee, and where it is going.
 */
export const sendOrderConfirmationEmail = async (
  to: string,
  data: OrderConfirmationEmailData
) => {
  const money = (n: number) => `₵${Number(n || 0).toFixed(2)}`;
  const subject = `Order confirmed — #${data.orderNumber}`;

  const itemRows = data.items
    .map(
      (item) => `
        <tr>
          <td style="padding: 10px 0; border-bottom: 1px solid #eceee9; color: #1a1f1c; font-size: 15px;">
            ${item.quantity} &times; ${item.name}
          </td>
          <td style="padding: 10px 0; border-bottom: 1px solid #eceee9; color: #1a1f1c; font-size: 15px; text-align: right; white-space: nowrap;">
            ${money(item.price * item.quantity)}
          </td>
        </tr>`
    )
    .join("");

  const html = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${subject}</title>
      </head>
      <body style="margin:0;padding:0;background-color:#f3f4f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f2;padding:24px 0;">
          <tr><td align="center">
            <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:10px;overflow:hidden;max-width:600px;">

              <tr>
                <td style="background-color:#0e6b58;padding:28px 36px;">
                  <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;">Order confirmed</h1>
                  <p style="margin:6px 0 0 0;color:rgba(255,255,255,0.9);font-size:15px;">
                    #${data.orderNumber}${data.restaurantName ? ` &middot; ${data.restaurantName}` : ""}
                  </p>
                </td>
              </tr>

              <tr>
                <td style="padding:32px 36px;">
                  <p style="margin:0 0 24px 0;color:#3f4a41;font-size:15px;line-height:1.6;">
                    ${data.customerName ? `Hi ${data.customerName},` : "Hi,"} thanks for your order.
                    We have sent it to the shop and you will get an update as soon as it is being prepared.
                  </p>

                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    ${itemRows}
                    <tr>
                      <td style="padding:12px 0 4px 0;color:#5c665d;font-size:14px;">Subtotal</td>
                      <td style="padding:12px 0 4px 0;color:#5c665d;font-size:14px;text-align:right;">${money(data.subtotal)}</td>
                    </tr>
                    <tr>
                      <td style="padding:4px 0;color:#5c665d;font-size:14px;">Delivery fee</td>
                      <td style="padding:4px 0;color:#5c665d;font-size:14px;text-align:right;">${money(data.deliveryFee)}</td>
                    </tr>
                    <tr>
                      <td style="padding:12px 0 0 0;border-top:2px solid #1a1f1c;color:#1a1f1c;font-size:17px;font-weight:700;">Total to pay</td>
                      <td style="padding:12px 0 0 0;border-top:2px solid #1a1f1c;color:#1a1f1c;font-size:17px;font-weight:700;text-align:right;">${money(data.grandTotal)}</td>
                    </tr>
                  </table>

                  <p style="margin:20px 0 0 0;color:#5c665d;font-size:13px;">Pay the rider on delivery.</p>

                  ${
                    data.deliveryAddress
                      ? `<p style="margin:24px 0 0 0;color:#5c665d;font-size:14px;line-height:1.6;">
                           <strong style="color:#1a1f1c;">Delivering to</strong><br>${data.deliveryAddress}
                         </p>`
                      : ""
                  }

                  <p style="margin:32px 0 0 0;">
                    <a href="${FRONTEND_URL}/order-status"
                       style="display:inline-block;background-color:#0e6b58;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-size:15px;font-weight:600;">
                      Track your order
                    </a>
                  </p>
                </td>
              </tr>

              <tr>
                <td style="padding:20px 36px;background-color:#f3f4f2;color:#8a9389;font-size:12px;">
                  AGO Deliver &middot; Need help? <a href="mailto:support@agodeliver.com" style="color:#0e6b58;">support@agodeliver.com</a>
                </td>
              </tr>

            </table>
          </td></tr>
        </table>
      </body>
    </html>
  `;

  const lines = [
    `ORDER CONFIRMED — #${data.orderNumber}`,
    data.restaurantName || "",
    "",
    ...data.items.map((i) => `${i.quantity} x ${i.name}  ${money(i.price * i.quantity)}`),
    "",
    `Subtotal      ${money(data.subtotal)}`,
    `Delivery fee  ${money(data.deliveryFee)}`,
    `Total to pay  ${money(data.grandTotal)}`,
    "",
    "Pay the rider on delivery.",
    data.deliveryAddress ? `Delivering to: ${data.deliveryAddress}` : "",
    "",
    `Track your order: ${FRONTEND_URL}/order-status`,
    "",
    "AGO Deliver — support@agodeliver.com",
  ];
  const text = lines.join("\n");

  return sendEmail({ to, subject, html, text });
};


/** Sends the password reset link. Template lives in ./passwordResetEmail. */
export const sendPasswordResetEmail = async (
  to: string,
  data: PasswordResetEmailData
) => {
  const { subject, html, text } = buildPasswordResetEmail(data);
  return sendEmail({ to, subject, html, text });
};

export default {
  sendEmail,
  sendNewOrderEmail,
  sendOrderStatusEmail,
  sendOrderConfirmationEmail,
  sendPasswordResetEmail,
};