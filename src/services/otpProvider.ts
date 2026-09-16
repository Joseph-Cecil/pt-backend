import { env } from "../config/env";
import { logger } from "../utils/logger";
import { WHATSAPP_OTP_TEMPLATES } from "../config/whatsappTemplates";
import { sendWhatsAppOtpTemplate } from "./whatsappCloudApi";

export type OtpChannel = "whatsapp" | "sms";

type SendArgs = {
  toE164: string;
  code: string;
  channel: OtpChannel;
};

const canSendWhatsApp = () =>
  env.WHATSAPP_OTP_ENABLED === "true" &&
  Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

const canSendSms = () =>
  Boolean(env.HUBTEL_SMS_CLIENT_ID && env.HUBTEL_SMS_CLIENT_SECRET);

const sendHubtelSms = async (toE164: string, code: string): Promise<void> => {
  const from = env.HUBTEL_SMS_FROM || "AgoDeliver";
  const auth = Buffer.from(
    `${env.HUBTEL_SMS_CLIENT_ID}:${env.HUBTEL_SMS_CLIENT_SECRET}`
  ).toString("base64");
  const content = `AgoDeliver code: ${code}. E expire in 10 minutes. Nobody for AgoDeliver go ask you for this code.`;

  const res = await fetch("https://smsc.hubtel.com/v1/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ From: from, To: toE164, Content: content }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    status?: number;
    Status?: number;
    message?: string;
    Message?: string;
  };
  const status = json.status ?? json.Status ?? res.status;
  // Hubtel often returns 0 for success in the JSON body.
  if (!res.ok || (typeof status === "number" && status !== 0 && status >= 400)) {
    throw Object.assign(
      new Error(json.message || json.Message || `Hubtel SMS HTTP ${res.status}`),
      { status: 503 }
    );
  }
};

/**
 * Delivery adapter.
 * - Non-production: log the code (never in production logs).
 * - Production WhatsApp: Meta Cloud API when WHATSAPP_OTP_ENABLED + credentials.
 * - Production SMS: Hubtel when client id/secret are set.
 */
export const sendOtp = async ({ toE164, code, channel }: SendArgs): Promise<OtpChannel> => {
  if (env.NODE_ENV !== "production") {
    logger.info({ to: toE164, channel, otp: code }, "OTP issued (non-production only)");
    return channel;
  }

  if (channel === "whatsapp") {
    if (!canSendWhatsApp()) {
      throw Object.assign(new Error("WhatsApp OTP is not configured"), { status: 503 });
    }
    const templateName = WHATSAPP_OTP_TEMPLATES[0].name;
    const result = await sendWhatsAppOtpTemplate({
      toE164,
      templateName,
      code,
    });
    if (!result.ok) {
      throw Object.assign(new Error(result.error || "WhatsApp OTP send failed"), {
        status: 503,
      });
    }
    return "whatsapp";
  }

  if (!canSendSms()) {
    throw Object.assign(new Error("SMS OTP is not configured"), { status: 503 });
  }
  await sendHubtelSms(toE164, code);
  return "sms";
};
