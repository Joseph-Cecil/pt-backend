/**
 * Copy to submit to Meta WhatsApp Business for review.
 * Production sends stay behind env flags until these are approved.
 */
export const WHATSAPP_OTP_TEMPLATES = [
  {
    name: "ago_otp_login",
    category: "AUTHENTICATION",
    body: "AgoDeliver code: {{1}}. E expire in 10 minutes. Nobody for AgoDeliver go ask you for this code.",
  },
] as const;

/**
 * Submit these to Meta Business Manager → WhatsApp → Message templates.
 * Body placeholders {{1}}, {{2}}, … map to bodyParams in enqueueWhatsApp.
 *
 * Suggested bodies:
 * - ago_vendor_new_order: "New order #{{1}} at {{2}} — {{3}} items, GH₵{{4}}. Reply A {{1}} accept, R reject, C cooking, K ready."
 * - ago_rider_new_order: "Delivery #{{1}} from {{2}} to {{3}}. Reply S at shop, O out, P paid, D delivered."
 * - ago_admin_new_order: "New order #{{1}} — {{2}} — GH₵{{3}}."
 * - ago_staff_order_update / ago_admin_order_update: "Order #{{1}} is now {{2}}."
 * - ago_order_preparing: "Order #{{1}} is being prepared."
 * - ago_order_ready: "Order #{{1}} is ready for pickup."
 * - ago_order_paid: "Payment received for order #{{1}}. Thank you!"
 */
export const WHATSAPP_ORDER_TEMPLATES = [
  { name: "ago_order_accepted", trigger: "order accepted" },
  { name: "ago_order_preparing", trigger: "order preparing" },
  { name: "ago_order_ready", trigger: "order ready for pickup" },
  { name: "ago_rider_assigned", trigger: "rider assigned" },
  { name: "ago_on_the_road", trigger: "on the road" },
  { name: "ago_order_paid", trigger: "payment received" },
  { name: "ago_delivered", trigger: "delivered" },
  { name: "ago_momo_agent_assigned", trigger: "MoMo agent assigned" },
  { name: "ago_quote_ready", trigger: "static-order quote ready" },
  { name: "ago_ad_live", trigger: "ad campaign live" },
  { name: "ago_vendor_new_order", trigger: "new order to vendor" },
  { name: "ago_rider_new_order", trigger: "new order to rider" },
  { name: "ago_admin_new_order", trigger: "new order to superadmin" },
  { name: "ago_staff_order_update", trigger: "order status to vendor/rider" },
  { name: "ago_admin_order_update", trigger: "order status to superadmin" },
] as const;
