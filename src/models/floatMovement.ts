import mongoose, { Schema } from "mongoose";

export type FloatMovementKind = "topup" | "cashout" | "cashin" | "adjust";

const floatMovementSchema = new Schema(
  {
    agent: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    request: { type: Schema.Types.ObjectId, ref: "MobileMoneyRequest", default: null },
    kind: {
      type: String,
      enum: ["topup", "cashout", "cashin", "adjust"],
      required: true,
    },
    amountGhs: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    note: { type: String, trim: true },
  },
  { timestamps: true }
);

floatMovementSchema.index({ agent: 1, createdAt: -1 });

const FloatMovement =
  mongoose.models.FloatMovement || mongoose.model("FloatMovement", floatMovementSchema);

export default FloatMovement;
