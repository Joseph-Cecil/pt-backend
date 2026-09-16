import mongoose from "mongoose";

const otpChallengeSchema = new mongoose.Schema(
  {
    whatsappNumber: { type: String, required: true, index: true },
    codeHash: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0, min: 0 },
    consumedAt: { type: Date, default: null },
    channel: { type: String, enum: ["whatsapp", "sms"], required: true },
    ip: { type: String, default: null, index: true },
  },
  { timestamps: true }
);

otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpChallengeSchema.index({ whatsappNumber: 1, createdAt: -1 });

const OtpChallenge =
  mongoose.models.OtpChallenge || mongoose.model("OtpChallenge", otpChallengeSchema);

export default OtpChallenge;
