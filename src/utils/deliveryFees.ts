/**
 * Customer-facing delivery fee.
 *
 * Same-neighbourhood fee → admin Settings.defaultDeliveryFee.
 * Cross-area hops → Settings.crossAreaFeesGhs ("fromSlug:toSlug"),
 * falling back to the launch matrix in config/launchGeo.
 */

import { FEE_MAX_GHS, FEE_MATRIX_GHS, quoteFeeBySlug as matrixQuote } from "../config/launchGeo";
import Settings from "../models/settings";
import { resolveRiderShareRates } from "../services/weeklyPayouts";

export { FEE_MAX_GHS } from "../config/launchGeo";
export const FEE_MIN_GHS = 1;

/** Sync fallback only — prefer resolveBaseDeliveryFeeGhs(). */
export const BASE_DELIVERY_FEE_GHS = 8;

/** @deprecated */
export const DELIVERY_FEE_PALAS_TOWN = BASE_DELIVERY_FEE_GHS;
/** @deprecated */
export const DELIVERY_FEE_DEFAULT = BASE_DELIVERY_FEE_GHS;

export const crossAreaFeeKey = (fromSlug: string, toSlug: string) =>
  `${fromSlug}:${toSlug}`;

/** Flatten launch matrix (excluding same-area) into admin-editable map shape. */
export const defaultCrossAreaFeesMap = (): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [from, row] of Object.entries(FEE_MATRIX_GHS)) {
    for (const [to, fee] of Object.entries(row)) {
      if (from === to) continue;
      if (typeof fee === "number" && Number.isFinite(fee)) {
        out[crossAreaFeeKey(from, to)] = fee;
      }
    }
  }
  return out;
};

const mapToObject = (raw: unknown): Record<string, number> => {
  if (!raw) return {};
  if (raw instanceof Map) {
    const o: Record<string, number> = {};
    for (const [k, v] of raw.entries()) {
      const n = Number(v);
      if (typeof k === "string" && Number.isFinite(n)) o[k] = n;
    }
    return o;
  }
  if (typeof raw === "object") {
    const o: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n)) o[k] = n;
    }
    return o;
  }
  return {};
};

/**
 * Effective cross-area fee table: launch defaults overlaid by Settings overrides.
 */
export const resolveCrossAreaFeesGhs = async (): Promise<Record<string, number>> => {
  const defaults = defaultCrossAreaFeesMap();
  const row = await Settings.findOne().select("crossAreaFeesGhs").lean();
  const stored = mapToObject((row as any)?.crossAreaFeesGhs);
  return { ...defaults, ...stored };
};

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
  sameAreaFeeGhs?: number,
  crossAreaFees?: Record<string, number>
): number | null => {
  if (sellerSlug === deliverToSlug) {
    const base = sameAreaFeeGhs ?? BASE_DELIVERY_FEE_GHS;
    if (base < FEE_MIN_GHS || base > FEE_MAX_GHS) return null;
    return base;
  }
  const key = crossAreaFeeKey(sellerSlug, deliverToSlug);
  const fromSettings = crossAreaFees?.[key];
  if (typeof fromSettings === "number" && Number.isFinite(fromSettings)) {
    if (fromSettings < FEE_MIN_GHS || fromSettings > FEE_MAX_GHS) return null;
    return fromSettings;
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
  const [base, cross] = await Promise.all([
    resolveBaseDeliveryFeeGhs(),
    resolveCrossAreaFeesGhs(),
  ]);
  if (sellerSlug === deliverToSlug) {
    return base;
  }
  const fee = quoteFeeBySlug(sellerSlug, deliverToSlug, base, cross);
  if (fee == null) {
    const legacy = matrixQuote(sellerSlug, deliverToSlug);
    if (legacy == null) {
      throw new NotServiceableError();
    }
    return legacy;
  }
  return fee;
};
