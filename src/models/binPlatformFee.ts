import mongoose from "mongoose";

/**
 * Weekly share of booking fees a bin collector owes Ago. Collectors take the booking
 * fee from the customer and remit feePct of the week's gross; their own gate price is
 * outside this ledger.
 * collectorKey is "user:<id>" or "partner:<id>" so app users and external
 * partners share one unique index.
 */
const binPlatformFeeSchema = new mongoose.Schema(
  {
    collectorKey: { type: String, required: true, index: true },
    collectorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    collectorPartner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BinCollectorPartner",
      default: null,
    },
    weekStart: { type: Date, required: true, index: true },
    weekEnd: { type: Date, required: true },
    jobsCount: { type: Number, default: 0 },
    grossCollectedGhs: { type: Number, default: 0 },
    promoDiscountGhs: { type: Number, default: 0 },
    feePct: { type: Number, required: true },
    amountDue: { type: Number, default: 0 },
    currency: { type: String, default: "GHS" },
    isPaid: { type: Boolean, default: false, index: true },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

binPlatformFeeSchema.index({ collectorKey: 1, weekStart: 1 }, { unique: true });

const BinPlatformFee =
  mongoose.models.BinPlatformFee || mongoose.model("BinPlatformFee", binPlatformFeeSchema);

export default BinPlatformFee;
