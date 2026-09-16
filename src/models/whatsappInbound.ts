import mongoose from "mongoose";

/** Idempotency store for Meta/Hubtel inbound webhooks. */
const whatsappInboundSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true, unique: true, index: true },
    from: { type: String, default: null },
    text: { type: String, default: null },
    receivedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const WhatsAppInbound =
  mongoose.models.WhatsAppInbound ||
  mongoose.model("WhatsAppInbound", whatsappInboundSchema);

export default WhatsAppInbound;
