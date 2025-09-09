import mongoose from "mongoose";

const settingsSchema = new mongoose.Schema({
  // Percentage of delivery fee that goes to delivery personnel (for both shop and static orders)
  deliveryFeePercentage: { type: Number, default: 60 }, 
  
  // Default delivery fee if not specified in an order
  defaultDeliveryFee: { type: Number, default: 5 },
  
  // Percentage of mobile money fee that goes to delivery personnel
  mobileMoneyFeeSharePercentage: { type: Number, default: 60 },
  
  // Keeping these for backward compatibility
  serviceFeePercentage: { type: Number, default: 60 },
  defaultServiceFeePercent: { type: Number, default: 0 },
  
  effectiveFrom: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

settingsSchema.pre("save", function (next) {
  (this as any).updatedAt = new Date();
  next();
});

const Settings = mongoose.model("Settings", settingsSchema);
export default Settings;