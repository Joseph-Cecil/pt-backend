import mongoose from "mongoose";

/**
 * Weekly handler pay: sharePct of Ago's platform share from jobs done by the
 * handler's riders (delivery-fee splits, static shopping fees, MoMo fee splits).
 * Goods and tips are excluded.
 */
const handlerPayoutSchema = new mongoose.Schema(
  {
    handler: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    weekStart: { type: Date, required: true, index: true },
    weekEnd: { type: Date, required: true },
    ridersCount: { type: Number, default: 0 },
    jobsCount: { type: Number, default: 0 },
    teamPlatformShareGhs: { type: Number, default: 0 },
    sharePct: { type: Number, required: true },
    amountDue: { type: Number, default: 0 },
    currency: { type: String, default: "GHS" },
    isPaid: { type: Boolean, default: false, index: true },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

handlerPayoutSchema.index({ handler: 1, weekStart: 1 }, { unique: true });

const HandlerPayout =
  mongoose.models.HandlerPayout || mongoose.model("HandlerPayout", handlerPayoutSchema);

export default HandlerPayout;
