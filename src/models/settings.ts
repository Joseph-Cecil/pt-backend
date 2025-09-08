import mongoose from "mongoose";

const settingsSchema = new mongoose.Schema({
  deliveryFeePercentage: { type: Number, default: 60 }, // percentage for delivery personnel from delivery fee
  serviceFeePercentage: { type: Number, default: 60 },  // percentage for delivery personnel from service fee
  defaultDeliveryFee: { type: Number, default: 5 }, // fallback per-order delivery fee if not set
  defaultServiceFeePercent: { type: Number, default: 0 }, // % of order total as service fee if not set
  mobileMoneyFeeSharePercentage: { type: Number, default: 60 }, // delivery share of MM fees
  effectiveFrom: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

settingsSchema.pre("save", function (next) {
  (this as any).updatedAt = new Date();
  next();
});

const Settings = mongoose.model("Settings", settingsSchema);
export default Settings;


