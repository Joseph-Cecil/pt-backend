import { env } from "../config/env";
import { logger } from "../utils/logger";

export const templatesLive = () =>
  env.WHATSAPP_TEMPLATES_LIVE === "true" &&
  Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

/**
 * Meta Cloud API template send. No-ops (returns skipped) when templates are not live.
 */
export const sendWhatsAppTemplate = async (args: {
  toE164: string;
  templateName: string;
  languageCode?: string;
  bodyParams?: string[];
}): Promise<{ ok: boolean; skipped?: boolean; messageId?: string; error?: string }> => {
  if (!templatesLive()) {
    logger.info(
      { to: args.toE164, template: args.templateName },
      "WhatsApp template queued locally (Meta send not live)"
    );
    return { ok: true, skipped: true };
  }

  const to = args.toE164.replace(/^\+/, "");
  const url = `https://graph.facebook.com/v19.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const components =
    args.bodyParams && args.bodyParams.length
      ? [
          {
            type: "body",
            parameters: args.bodyParams.map((text) => ({ type: "text", text })),
          },
        ]
      : undefined;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: args.templateName,
          language: { code: args.languageCode || "en" },
          ...(components ? { components } : {}),
        },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error?.message || `HTTP ${res.status}`,
      };
    }
    const messageId = json?.messages?.[0]?.id;
    return { ok: true, messageId };
  } catch (err: any) {
    return { ok: false, error: err?.message || "send failed" };
  }
};

/**
 * Authentication OTP template. Uses WHATSAPP_OTP_ENABLED, not the order-template
 * WHATSAPP_TEMPLATES_LIVE gate — OTP must work once Meta approves the auth template.
 */
export const sendWhatsAppOtpTemplate = async (args: {
  toE164: string;
  templateName: string;
  code: string;
  languageCode?: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> => {
  if (
    env.WHATSAPP_OTP_ENABLED !== "true" ||
    !env.WHATSAPP_ACCESS_TOKEN ||
    !env.WHATSAPP_PHONE_NUMBER_ID
  ) {
    return { ok: false, error: "WhatsApp OTP is not configured" };
  }

  const to = args.toE164.replace(/^\+/, "");
  const url = `https://graph.facebook.com/v19.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: args.templateName,
          language: { code: args.languageCode || "en" },
          components: [
            {
              type: "body",
              parameters: [{ type: "text", text: args.code }],
            },
            {
              type: "button",
              sub_type: "url",
              index: "0",
              parameters: [{ type: "text", text: args.code }],
            },
          ],
        },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      // Some auth templates are body-only; retry without the URL button.
      if (json?.error?.message?.toLowerCase?.().includes("button")) {
        const retry = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to,
            type: "template",
            template: {
              name: args.templateName,
              language: { code: args.languageCode || "en" },
              components: [
                {
                  type: "body",
                  parameters: [{ type: "text", text: args.code }],
                },
              ],
            },
          }),
        });
        const retryJson = (await retry.json().catch(() => ({}))) as any;
        if (!retry.ok) {
          return {
            ok: false,
            error: retryJson?.error?.message || `HTTP ${retry.status}`,
          };
        }
        return { ok: true, messageId: retryJson?.messages?.[0]?.id };
      }
      return {
        ok: false,
        error: json?.error?.message || `HTTP ${res.status}`,
      };
    }
    return { ok: true, messageId: json?.messages?.[0]?.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || "send failed" };
  }
};

/** Free-form text within the customer care window. Same live gate as templates. */
export const sendWhatsAppText = async (args: {
  toE164: string;
  text: string;
}): Promise<{ ok: boolean; skipped?: boolean; messageId?: string; error?: string }> => {
  if (!templatesLive()) {
    logger.info({ to: args.toE164 }, "WhatsApp text queued locally (Meta send not live)");
    return { ok: true, skipped: true };
  }

  const to = args.toE164.replace(/^\+/, "");
  const url = `https://graph.facebook.com/v19.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body: args.text.slice(0, 4000) },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      return { ok: false, error: json?.error?.message || `HTTP ${res.status}` };
    }
    return { ok: true, messageId: json?.messages?.[0]?.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || "send failed" };
  }
};
