import mongoose from "mongoose";

/**
 * External / municipal collector when there is no app user.
 * Handler assigns by area; we WhatsApp this number for new jobs.
 */
const binCollectorPartnerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    whatsappNumber: { type: String, required: true, trim: true },
    areas: { type: [String], default: [] },
    active: { type: Boolean, default: true, index: true },
    notes: { type: String, default: "" },
    /** Optional linked delivery user who is trained for bins. */
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

binCollectorPartnerSchema.index({ areas: 1, active: 1 });

const BinCollectorPartner =
  mongoose.models.BinCollectorPartner ||
  mongoose.model("BinCollectorPartner", binCollectorPartnerSchema);

export default BinCollectorPartner;
