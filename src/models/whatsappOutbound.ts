import mongoose from "mongoose";

/**
 * Durable outbound WhatsApp queue.
 * Always enqueue; only attempt Meta Cloud API when WHATSAPP_TEMPLATES_LIVE=true.
 */
const whatsappOutboundSchema = new mongoose.Schema(
  {
    toE164: { type: String, required: true, index: true },
    messageType: { type: String, enum: ["template", "text"], default: "template" },
    templateName: { type: String, required: true, index: true },
    languageCode: { type: String, default: "en" },
    bodyParams: { type: [String], default: [] },
    previewText: { type: String, default: "" },
    relatedOrderId: { type: mongoose.Schema.Types.ObjectId, default: null },
    relatedKind: {
      type: String,
      enum: ["shop", "static", "momo", "gas", "wellness", "ad", "otp", "other"],
      default: "other",
    },
    status: {
      type: String,
      enum: ["queued", "sent", "failed", "skipped"],
      default: "queued",
      index: true,
    },
    metaMessageId: { type: String, default: null },
    error: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

whatsappOutboundSchema.index({ status: 1, createdAt: 1 });

const WhatsAppOutbound =
  mongoose.models.WhatsAppOutbound ||
  mongoose.model("WhatsAppOutbound", whatsappOutboundSchema);

export default WhatsAppOutbound;
