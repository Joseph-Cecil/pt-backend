import mongoose, { Schema } from "mongoose";

export type ReferralCreditKind =
  | "referee_signup"
  | "referrer_reward"
  | "referee_reward"
  | "referrer_qualified";

const referralCreditSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    counterpart: { type: Schema.Types.ObjectId, ref: "User", default: null },
    order: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    kind: {
      type: String,
      enum: ["referee_signup", "referrer_reward", "referee_reward", "referrer_qualified"],
      required: true,
    },
    amountGhs: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

referralCreditSchema.index({ user: 1, kind: 1, order: 1 });

const ReferralCredit =
  mongoose.models.ReferralCredit || mongoose.model("ReferralCredit", referralCreditSchema);

export default ReferralCredit;
