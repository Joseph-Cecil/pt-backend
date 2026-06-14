import mongoose from "mongoose";

const mobileMoneyRequestSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  type: { type: String, enum: ["deposit", "withdraw", "cashout", "cashin"], required: true },
  network: { type: String, enum: ["MTN", "Vodafone", "AirtelTigo", "Other"], required: true },
  amount: { type: Number, required: true, min: 1 },
  fee: { type: Number, required: true, default: 0 },
  customerName: { type: String },
  phoneNumber: { type: String },
  areaName: { type: String },
  streetName: { type: String },
  houseNumber: { type: String },
  notes: { type: String },
  status: { type: String, enum: ["pending", "assigned", "in_progress", "completed", "cancelled"], default: "pending", index: true },
  deliveryPersonnel: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  createdAt: { type: Date, default: Date.now }
});

mobileMoneyRequestSchema.index({ deliveryPersonnel: 1, status: 1 });
mobileMoneyRequestSchema.index({ createdAt: -1 });

const MobileMoneyRequest = mongoose.model("MobileMoneyRequest", mobileMoneyRequestSchema);
export default MobileMoneyRequest;


