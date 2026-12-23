import { FEE_MAX_GHS, FEE_MIN_GHS } from "../utils/deliveryFees";

const PERCENT_FIELDS: Record<string, string> = {
  deliveryFeePercentage: "Rider delivery share",
  serviceFeePercentage: "Service fee share",
  mobileMoneyFeeSharePercentage: "Rider mobile money share",
  defaultServiceFeePercent: "Service fee",
  momoFeePct: "Mobile money fee",
  binPlatformFeePercentage: "Bin platform fee",
  handlerSharePercentage: "Handler share",
  referralFirstOrderDeliveryDiscountPct: "Referral discount",
};

/** Fees that orders and quotes refuse outside this range, so they can't be saved either. */
const DELIVERY_FEE_FIELDS: Record<string, string> = {
  defaultDeliveryFee: "The delivery fee",
  staticDeliveryFeeGhs: "The buy-for-me delivery fee",
};

/** Why these admin settings can't be saved, or null when they are fine. */
export const settingsError = (body: Record<string, unknown>): string | null => {
  for (const [key, label] of Object.entries(PERCENT_FIELDS)) {
    const value = body[key];
    if (typeof value === "number" && !(value >= 0 && value <= 100)) {
      return `${label} must be between 0% and 100%`;
    }
  }
  for (const [key, label] of Object.entries(DELIVERY_FEE_FIELDS)) {
    const fee = body[key];
    if (typeof fee === "number" && !(fee >= FEE_MIN_GHS && fee <= FEE_MAX_GHS)) {
      return `${label} must be between ₵${FEE_MIN_GHS} and ₵${FEE_MAX_GHS}`;
    }
  }
  return null;
};

/**
 * Most a gas fill can cost. Twice the list price leaves room for price rises,
 * and never under ₵500 because the app's default fill is the same for every size.
 */
export const maxGasFillGhs = (fullPriceGhs: number): number =>
  Math.max(500, 2 * (Number(fullPriceGhs) || 0));
