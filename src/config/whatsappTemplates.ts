/**
 * Copy to submit to Meta WhatsApp Business for review.
 * Production sends stay behind env flags until these are approved.
 *
 * Body placeholders {{1}}, {{2}}, … map 1:1, in order, to the bodyParams
 * passed at each enqueueWhatsApp() callsite (see whatsappOrderHooks.ts and
 * whatsappStaffNotify.ts). Each variable is used once in the body.
 * In Meta Business Manager, create each template with this name, category,
 * language (English) and body, and supply a sample value per placeholder.
 */
export type WhatsAppTemplateCategory =
  | "UTILITY"
  | "MARKETING"
  | "AUTHENTICATION";

export const WHATSAPP_OTP_TEMPLATES = [
  {
    name: "ago_otp_login",
    category: "AUTHENTICATION" as WhatsAppTemplateCategory,
    body: "AgoDeliver code: {{1}}. E expire in 10 minutes. Nobody for AgoDeliver go ask you for this code.",
    params: ["code"],
  },
] as const;

export const WHATSAPP_ORDER_TEMPLATES = [
  // Customer order-status templates — 1 param: the short order code.
  {
    name: "ago_order_accepted",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "order accepted",
    body: "Your AgoDeliver order #{{1}} has been accepted by the shop. We will update you when it is ready.",
    params: ["code"],
  },
  {
    name: "ago_order_preparing",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "order preparing",
    body: "Your AgoDeliver order #{{1}} is being prepared.",
    params: ["code"],
  },
  {
    name: "ago_order_ready",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "order ready for pickup",
    body: "Your AgoDeliver order #{{1}} is ready for pickup. Your rider will collect it soon.",
    params: ["code"],
  },
  {
    name: "ago_rider_assigned",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "rider assigned",
    body: "A rider has been assigned to your AgoDeliver order #{{1}}. The rider will pick up your order soon.",
    params: ["code"],
  },
  {
    name: "ago_on_the_road",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "on the road",
    body: "Your rider is on the way with AgoDeliver order #{{1}}.",
    params: ["code"],
  },
  {
    name: "ago_order_paid",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "payment received",
    body: "Payment has been received for your AgoDeliver order #{{1}}. Thank you for ordering with AgoDeliver.",
    params: ["code"],
  },
  {
    name: "ago_delivered",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "delivered",
    body: "Your AgoDeliver order #{{1}} has been delivered. Amee! Thank you for ordering with AgoDeliver.",
    params: ["code"],
  },
  {
    name: "ago_momo_agent_assigned",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "MoMo agent assigned",
    body: "An agent has been assigned to your AgoDeliver MoMo request {{1}}. The agent will contact you to complete it.",
    params: ["code"],
  },
  // Static-order quote — 2 params: tracking id, formatted total (e.g. "₵45.00").
  // The customer's "1"/"2" reply is handled by whatsappInbound.handleQuoteReply.
  {
    name: "ago_quote_ready",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "static-order quote ready",
    body: "Your AgoDeliver quote for request {{1}} is ready: total {{2}}. Reply 1 to confirm the quote, or 2 if you want to change anything.",
    params: ["trackingId", "total"],
  },
  // Marketing — 1 param: campaign title/headline. Only send to opted-in users.
  {
    name: "ago_ad_live",
    category: "MARKETING" as WhatsAppTemplateCategory,
    trigger: "ad campaign live",
    body: "New on AgoDeliver: {{1}}. Open the app to check it out.",
    params: ["campaignTitle"],
  },
  // Staff templates. Reply instructions match the inbound parsers in
  // whatsappInbound.ts: vendor "A/R/C/K <code>", rider "S/O/P/D <code>".
  {
    name: "ago_vendor_new_order",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "new order to vendor",
    body: "New AgoDeliver order #{{1}} at {{2}}: {{3}} item(s), GH₵{{4}}. Reply A <code> accept, R <code> reject, C <code> cooking, K <code> ready, using the order code above.",
    params: ["code", "shopName", "itemCount", "total"],
  },
  {
    name: "ago_rider_new_order",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "new order to rider",
    // Also reused for static/MoMo jobs: {{2}} is the job kind and {{3}} a
    // one-line summary (see notifyNewServiceJobWhatsApp).
    body: "New AgoDeliver delivery #{{1}} from {{2}} to {{3}}. Reply S <code> at shop, O <code> out, P <code> paid, D <code> delivered, using the code above.",
    params: ["code", "shopName", "area"],
  },
  {
    name: "ago_admin_new_order",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "new order to superadmin",
    // Restaurant orders pass the total as {{3}}; static/MoMo jobs pass a
    // one-line summary instead, so keep the body neutral.
    body: "New AgoDeliver order #{{1}} — {{2}} — {{3}}.",
    params: ["code", "shopName", "total"],
  },
  {
    name: "ago_staff_order_update",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "order status to vendor/rider",
    body: "AgoDeliver update: order #{{1}} is now {{2}}.",
    params: ["code", "statusLabel"],
  },
  {
    name: "ago_admin_order_update",
    category: "UTILITY" as WhatsAppTemplateCategory,
    trigger: "order status to superadmin",
    body: "AgoDeliver admin update: order #{{1}} is now {{2}}.",
    params: ["code", "statusLabel"],
  },
] as const;
