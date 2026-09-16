import crypto from "crypto";
import { Request, Response } from "express";
import { env } from "../config/env";
import WhatsAppInbound from "../models/whatsappInbound";
import { processInboundWhatsApp } from "../services/whatsappInbound";
import { logger } from "../utils/logger";

/** Meta webhook handshake. */
export const verifyWhatsApp = (req: Request, res: Response) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    env.WHATSAPP_VERIFY_TOKEN &&
    token === env.WHATSAPP_VERIFY_TOKEN
  ) {
    return res.status(200).send(String(challenge ?? ""));
  }
  return res.sendStatus(403);
};

const signatureOk = (req: Request) => {
  const secret = env.WHATSAPP_APP_SECRET;
  if (!secret) return env.NODE_ENV !== "production";
  const header = req.get("x-hub-signature-256") || "";
  const raw: Buffer =
    (req as any).rawBody instanceof Buffer
      ? (req as any).rawBody
      : Buffer.from(typeof req.body === "string" ? req.body : "", "utf8");
  const expected =
    "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

type WaMsg = {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  timestamp?: string;
};

/**
 * Inbound webhook: HMAC on raw body, idempotent message id, then command parse.
 */
export const receiveWhatsApp = async (req: Request, res: Response) => {
  if (!signatureOk(req)) {
    return res.sendStatus(403);
  }

  // Ack Meta quickly; process after response when possible.
  res.sendStatus(200);

  const body = req.body as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          messages?: WaMsg[];
          metadata?: { phone_number_id?: string };
        };
      }>;
    }>;
  };

  const messages =
    body?.entry?.flatMap((e) =>
      e.changes?.flatMap((c) => c.value?.messages ?? []) ?? []
    ) ?? [];

  for (const msg of messages) {
    if (!msg?.id) continue;
    let isNew = true;
    try {
      await WhatsAppInbound.create({
        messageId: msg.id,
        from: msg.from ?? null,
        text: msg.text?.body ?? null,
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        isNew = false;
      } else {
        logger.error({ err, messageId: msg.id }, "WhatsApp inbound store failed");
        continue;
      }
    }
    if (!isNew) continue;

    const text = (msg.text?.body || "").trim();
    if (!text || !msg.from) continue;

    try {
      await processInboundWhatsApp({
        fromDigits: msg.from,
        text,
        messageId: msg.id,
        threadId: body?.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id || null,
      });
    } catch (err) {
      logger.error({ err, messageId: msg.id }, "WhatsApp inbound process failed");
    }
  }
};
