import mongoose from "mongoose";

const settingsSchema = new mongoose.Schema({
  deliveryFeePercentage: { type: Number, default: 60 },
  defaultDeliveryFee: { type: Number, default: 5 },
  mobileMoneyFeeSharePercentage: { type: Number, default: 60 },
  weeklyShopFeeGhs: { type: Number, default: 50 },
  binPlatformFeePercentage: { type: Number, default: 70 },
  handlerSharePercentage: { type: Number, default: 10 },
  gasDeliveryFeeGhs: { type: Number, default: 10 },
  wellnessDeliveryFeeGhs: { type: Number, default: 15 },
  staticDeliveryFeeGhs: { type: Number, default: 8 },
  staticShoppingFeeGhs: { type: Number, default: 10 },
  momoFeePct: { type: Number, default: 3 },
  momoFeeFloorGhs: { type: Number, default: 1 },
  momoFeeCapGhs: { type: Number, default: 20 },
  /**
   * Cross-area delivery fees (GHS), keyed "fromSlug:toSlug".
   * Same-area uses defaultDeliveryFee. Missing keys fall back to launchGeo matrix.
   */
  crossAreaFeesGhs: { type: Map, of: Number, default: {} },
  serviceFeePercentage: { type: Number, default: 60 },
  defaultServiceFeePercent: { type: Number, default: 0 },
  effectiveFrom: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

settingsSchema.pre("save", function (next) {
  (this as any).updatedAt = new Date();
  next();
});

const Settings = mongoose.model("Settings", settingsSchema);
export default Settings;
