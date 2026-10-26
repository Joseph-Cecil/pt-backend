import { Request, Response } from "express";
import WhatsAppOutbound from "../models/whatsappOutbound";
import { flushWhatsAppOutbound } from "../services/whatsappOutbound";
import { sendWhatsAppTemplate, sendWhatsAppText, templatesLive } from "../services/whatsappCloudApi";
import { logAdminAction } from "../utils/audit";
import { env } from "../config/env";

const STATUSES = ["queued", "sent", "failed", "skipped"] as const;

export const listWhatsAppOutbound = async (req: Request, res: Response) => {
  try {
    const status = String(req.query.status || "").trim();
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {};
    if (status && (STATUSES as readonly string[]).includes(status)) {
      filter.status = status;
    }

    const [rows, total, counts] = await Promise.all([
      WhatsAppOutbound.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WhatsAppOutbound.countDocuments(filter),
      WhatsAppOutbound.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    const byStatus: Record<string, number> = {
      queued: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
    };
    for (const c of counts) {
      if (c._id && byStatus[c._id] !== undefined) {
        byStatus[c._id] = c.count;
      }
    }

    return res.json({
      rows,
      total,
      page,
      limit,
      byStatus,
      live: templatesLive(),
      templatesLiveFlag: env.WHATSAPP_TEMPLATES_LIVE === "true",
      hasCredentials: Boolean(
        env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID
      ),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Unable to list WhatsApp queue" });
  }
};

/** Re-queue a single failed/skipped/queued row and attempt send now. */
export const retryWhatsAppOutbound = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const doc = await WhatsAppOutbound.findById(id);
    if (!doc) return res.status(404).json({ message: "Message not found" });

    if (doc.status === "sent") {
      return res.status(400).json({ message: "Already sent" });
    }

    const isText =
      doc.messageType === "text" || doc.templateName === "__session_text__";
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
    } else if (result.ok) {
      doc.status = "sent";
      doc.metaMessageId = result.messageId || null;
      doc.sentAt = new Date();
      doc.error = null;
    } else {
      doc.status = "failed";
      doc.error = result.error || "send_failed";
    }
    await doc.save();

    logAdminAction({
      actor: String((req as any).userId || ""),
      action: "WHATSAPP_RETRY",
      targetModel: "WhatsAppOutbound",
      targetId: id,
      metadata: { status: doc.status, error: doc.error },
      ip: req.ip,
    });

    return res.json(doc);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Unable to retry message" });
  }
};

/** Drain queued/failed rows (same worker as the cron flush). */
export const flushWhatsAppQueue = async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Math.max(Number(req.body?.limit) || 40, 1), 100);
    const result = await flushWhatsAppOutbound(limit);

    logAdminAction({
      actor: String((req as any).userId || ""),
      action: "WHATSAPP_FLUSH",
      targetModel: "WhatsAppOutbound",
      metadata: result,
      ip: req.ip,
    });

    return res.json(result);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Unable to flush queue" });
  }
};
