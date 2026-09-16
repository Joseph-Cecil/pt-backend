import mongoose from "mongoose";

/** Per-phone conversation state for inbound WhatsApp flows. */
const whatsappConversationSchema = new mongoose.Schema(
  {
    phoneE164: { type: String, required: true, unique: true, index: true },
    state: {
      type: String,
      enum: ["idle", "awaiting_quote", "quote_sent", "awaiting_change"],
      default: "idle",
    },
    pendingStaticOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StaticOrder",
      default: null,
    },
    lastInboundText: { type: String, default: "" },
    threadId: { type: String, default: null },
  },
  { timestamps: true }
);

const WhatsAppConversation =
  mongoose.models.WhatsAppConversation ||
  mongoose.model("WhatsAppConversation", whatsappConversationSchema);

export default WhatsAppConversation;
