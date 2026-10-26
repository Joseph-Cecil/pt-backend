import mongoose from "mongoose";

/**
 * End-of-day cash remittance: rider → handler → admin visibility.
 * expected* is server-computed from delivered/paid jobs; declared is what
 * the rider says they handed over. Variance is how we catch cheating.
 */
const dailyRemittanceSchema = new mongoose.Schema(
  {
    dateKey: { type: String, required: true, index: true }, // YYYY-MM-DD (Africa/Accra)
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    handlerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    expectedCollectedGhs: { type: Number, default: 0 },
    expectedRemitGhs: { type: Number, default: 0 },
    riderKeepGhs: { type: Number, default: 0 },
    tipsGhs: { type: Number, default: 0 },
    feeShareGhs: { type: Number, default: 0 },
    declaredRemitGhs: { type: Number, default: null },
    varianceGhs: { type: Number, default: 0 },
    jobCount: { type: Number, default: 0 },
    breakdown: {
      shopCollectedGhs: { type: Number, default: 0 },
      shopCount: { type: Number, default: 0 },
      staticCollectedGhs: { type: Number, default: 0 },
      staticCount: { type: Number, default: 0 },
      gasCollectedGhs: { type: Number, default: 0 },
      gasCount: { type: Number, default: 0 },
      wellnessCollectedGhs: { type: Number, default: 0 },
      wellnessCount: { type: Number, default: 0 },
    },
    note: { type: String, default: "", maxlength: 400 },
    status: {
      type: String,
      enum: [
        "open", // computed, not yet submitted
        "submitted", // rider declared
        "handler_confirmed",
        "disputed",
        "admin_cleared",
      ],
      default: "open",
      index: true,
    },
    submittedAt: { type: Date, default: null },
    handlerConfirmedAt: { type: Date, default: null },
    handlerConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    disputedAt: { type: Date, default: null },
    disputeReason: { type: String, default: "" },
    adminClearedAt: { type: Date, default: null },
    adminClearedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

dailyRemittanceSchema.index({ riderId: 1, dateKey: 1 }, { unique: true });
dailyRemittanceSchema.index({ handlerId: 1, dateKey: 1, status: 1 });
dailyRemittanceSchema.index({ status: 1, dateKey: -1 });

const DailyRemittance =
  mongoose.models.DailyRemittance ||
  mongoose.model("DailyRemittance", dailyRemittanceSchema);

export default DailyRemittance;
