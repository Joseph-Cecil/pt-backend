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

export const WHATSAPP_ORDER_TEMPLATES = [
  { name: "ago_order_accepted", trigger: "order accepted" },
  { name: "ago_rider_assigned", trigger: "rider assigned" },
  { name: "ago_on_the_road", trigger: "on the road" },
  { name: "ago_delivered", trigger: "delivered" },
  { name: "ago_momo_agent_assigned", trigger: "MoMo agent assigned" },
  { name: "ago_quote_ready", trigger: "static-order quote ready" },
  { name: "ago_ad_live", trigger: "ad campaign live" },
] as const;
