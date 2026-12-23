import mongoose from "mongoose";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

const settingsSchema = new mongoose.Schema({
  deliveryFeePercentage: { type: Number, default: 60 },
  defaultDeliveryFee: { type: Number, default: PAYOUT_CONFIG.PER_ORDER_BASE_FEE },
  mobileMoneyFeeSharePercentage: { type: Number, default: 60 },
  weeklyShopFeeGhs: { type: Number, default: 50 },
  binPlatformFeePercentage: { type: Number, default: 70 },
  /** Optional flat system-wide bin booking fee (₵). Null uses the tiered ₵8–₵30 defaults. */
  binBookingFeeGhs: { type: Number, default: null },
  handlerSharePercentage: { type: Number, default: 10 },
  gasDeliveryFeeGhs: { type: Number, default: 10 },
  wellnessDeliveryFeeGhs: { type: Number, default: 15 },
  staticDeliveryFeeGhs: { type: Number, default: 8 },
  staticShoppingFeeGhs: { type: Number, default: 10 },
  momoFeePct: { type: Number, default: 3 },
  momoFeeFloorGhs: { type: Number, default: 1 },
  momoFeeCapGhs: { type: Number, default: 20 },
  /** Percentage off delivery fee for a referred friend's first order (0–100). */
  referralFirstOrderDeliveryDiscountPct: { type: Number, default: 50, min: 0, max: 100 },
  /** Dynamic gas cylinder sizes and their full-fill prices (GHS). */
  gasCylinderPricesGhs: {
    type: [
      {
        size: { type: String, required: true, trim: true },
        fullPriceGhs: { type: Number, required: true, min: 0 },
      },
    ],
    default: [
      { size: "3kg", fullPriceGhs: 25 },
      { size: "6kg", fullPriceGhs: 50 },
      { size: "12.5kg", fullPriceGhs: 120 },
      { size: "25kg", fullPriceGhs: 230 },
      { size: "50kg", fullPriceGhs: 450 },
    ],
  },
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
