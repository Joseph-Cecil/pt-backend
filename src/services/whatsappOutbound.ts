import WhatsAppOutbound from "../models/whatsappOutbound";
import { sendWhatsAppTemplate, sendWhatsAppText } from "./whatsappCloudApi";
import { logger } from "../utils/logger";

export type EnqueueWhatsAppArgs = {
  toE164: string;
  templateName: string;
  bodyParams?: string[];
  previewText?: string;
  relatedOrderId?: string;
  relatedKind?: "shop" | "static" | "momo" | "gas" | "wellness" | "ad" | "otp" | "other";
};

export type EnqueueTextArgs = {
  toE164: string;
  text: string;
  relatedOrderId?: string;
  relatedKind?: EnqueueWhatsAppArgs["relatedKind"];
};

/** Always persist; attempt Meta send immediately when live. */
export const enqueueWhatsApp = async (args: EnqueueWhatsAppArgs) => {
  const doc = await WhatsAppOutbound.create({
    toE164: args.toE164,
    messageType: "template",
    templateName: args.templateName,
    bodyParams: args.bodyParams || [],
    previewText: args.previewText || "",
    relatedOrderId: args.relatedOrderId || null,
    relatedKind: args.relatedKind || "other",
    status: "queued",
  });

  const result = await sendWhatsAppTemplate({
    toE164: args.toE164,
    templateName: args.templateName,
    bodyParams: args.bodyParams,
  });

  doc.attempts = 1;
  if (result.skipped) {
    doc.status = "skipped";
    doc.error = "templates_not_live";
  } else if (result.ok) {
    doc.status = "sent";
    doc.metaMessageId = result.messageId || null;
    doc.sentAt = new Date();
  } else {
    doc.status = "failed";
    doc.error = result.error || "send_failed";
  }
  await doc.save();
  return doc;
};

/** Session text (24h window). Queued even when templates are not live. */
export const enqueueWhatsAppText = async (args: EnqueueTextArgs) => {
  const doc = await WhatsAppOutbound.create({
    toE164: args.toE164,
    messageType: "text",
    templateName: "__session_text__",
    bodyParams: [args.text],
    previewText: args.text.slice(0, 200),
    relatedOrderId: args.relatedOrderId || null,
    relatedKind: args.relatedKind || "other",
    status: "queued",
  });

  const result = await sendWhatsAppText({ toE164: args.toE164, text: args.text });
  doc.attempts = 1;
  if (result.skipped) {
    doc.status = "skipped";
    doc.error = "templates_not_live";
  } else if (result.ok) {
    doc.status = "sent";
    doc.metaMessageId = result.messageId || null;
    doc.sentAt = new Date();
  } else {
    doc.status = "failed";
    doc.error = result.error || "send_failed";
  }
  await doc.save();
  return doc;
};

/** Drain queued/failed rows (worker). */
export const flushWhatsAppOutbound = async (limit = 30) => {
  const rows = await WhatsAppOutbound.find({
    status: { $in: ["queued", "failed"] },
    attempts: { $lt: 5 },
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const doc of rows) {
    const isText = doc.messageType === "text" || doc.templateName === "__session_text__";
    const result = isText
      ? await sendWhatsAppText({
          toE164: doc.toE164,
          text: (doc.bodyParams && doc.bodyParams[0]) || doc.previewText || "",
        })
      : await sendWhatsAppTemplate({
          toE164: doc.toE164,
          templateName: doc.templateName,
          bodyParams: doc.bodyParams || [],
        });
    doc.attempts = (doc.attempts || 0) + 1;
    if (result.skipped) {
      doc.status = "skipped";
      doc.error = "templates_not_live";
      skipped += 1;
    } else if (result.ok) {
      doc.status = "sent";
      doc.metaMessageId = result.messageId || null;
      doc.sentAt = new Date();
      doc.error = null;
      sent += 1;
    } else {
      doc.status = "failed";
      doc.error = result.error || "send_failed";
      failed += 1;
    }
    await doc.save();
  }

  if (sent || skipped || failed) {
    logger.info({ sent, skipped, failed }, "WhatsApp outbound flush");
  }
  return { sent, skipped, failed, checked: rows.length };
};
