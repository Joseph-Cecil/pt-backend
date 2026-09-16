/**
 * Customer-facing delivery fee.
 *
 * Same-neighbourhood fee comes from admin Settings.defaultDeliveryFee.
 * Cross-area hops stay on the launch matrix.
 *
 * Keep in lockstep with `pt-frontend/src/utils/deliveryFees.ts`.
 */

import { FEE_MAX_GHS, FEE_MATRIX_GHS, quoteFeeBySlug as matrixQuote } from "../config/launchGeo";
import { resolveRiderShareRates } from "../services/weeklyPayouts";

export { FEE_MAX_GHS } from "../config/launchGeo";
export const FEE_MIN_GHS = 1;

/** Sync fallback only — prefer resolveBaseDeliveryFeeGhs(). */
export const BASE_DELIVERY_FEE_GHS = 8;

/** @deprecated */
export const DELIVERY_FEE_PALAS_TOWN = BASE_DELIVERY_FEE_GHS;
/** @deprecated */
export const DELIVERY_FEE_DEFAULT = BASE_DELIVERY_FEE_GHS;

export const resolveBaseDeliveryFeeGhs = async (): Promise<number> => {
  const rates = await resolveRiderShareRates();
  return rates.perOrderBaseFee;
};

/** Legacy helper: same-area stub. Prefer quoteDeliveryFeeGhs. */
export const calculateDeliveryFee = (_areaName?: string): number => {
  return BASE_DELIVERY_FEE_GHS;
};

export class NotServiceableError extends Error {
  constructor(message = "That drop-off is not serviceable from this shop") {
    super(message);
    this.name = "NotServiceableError";
  }
}

export const quoteFeeBySlug = (
  sellerSlug: string,
  deliverToSlug: string,
  sameAreaFeeGhs?: number
): number | null => {
  if (sellerSlug === deliverToSlug) {
    const base = sameAreaFeeGhs ?? BASE_DELIVERY_FEE_GHS;
    if (base < FEE_MIN_GHS || base > FEE_MAX_GHS) return null;
    return base;
  }
  const fee = FEE_MATRIX_GHS[sellerSlug]?.[deliverToSlug];
  if (typeof fee !== "number" || !Number.isFinite(fee)) return null;
  if (fee < FEE_MIN_GHS || fee > FEE_MAX_GHS) return null;
  return fee;
};

export const quoteDeliveryFeeGhs = async (
  sellerSlug: string | null | undefined,
  deliverToSlug: string | null | undefined
): Promise<number> => {
  if (!sellerSlug || !deliverToSlug) {
    throw new NotServiceableError("Pick a delivery area before checkout");
  }
  const base = await resolveBaseDeliveryFeeGhs();
  if (sellerSlug === deliverToSlug) {
    return base;
  }
  const fee = quoteFeeBySlug(sellerSlug, deliverToSlug, base);
  if (fee == null) {
    const legacy = matrixQuote(sellerSlug, deliverToSlug);
    if (legacy == null) {
      throw new NotServiceableError();
    }
    return legacy;
  }
  return fee;
};
