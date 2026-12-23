import Settings from "../models/settings";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

export type GasCylinderOption = {
  size: string;
  fullPriceGhs: number;
};

export const DEFAULT_GAS_CYLINDERS: GasCylinderOption[] = [
  { size: "3kg", fullPriceGhs: 25 },
  { size: "6kg", fullPriceGhs: 50 },
  { size: "12.5kg", fullPriceGhs: 120 },
  { size: "25kg", fullPriceGhs: 230 },
  { size: "50kg", fullPriceGhs: 450 },
];

export const normalizeGasCylinders = (raw: unknown): GasCylinderOption[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GasCylinderOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const size = String((item as any).size || "").trim();
    const price = Number((item as any).fullPriceGhs);
    if (!size || size.length > 32 || !Number.isFinite(price) || price <= 0) continue;
    const key = size.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ size, fullPriceGhs: Math.round(price * 100) / 100 });
  }
  return out;
};

export type ServiceFeeConfig = {
  shopDeliveryFeeGhs: number;
  gasDeliveryFeeGhs: number;
  wellnessDeliveryFeeGhs: number;
  staticDeliveryFeeGhs: number;
  staticShoppingFeeGhs: number;
  momoFeePct: number;
  momoFeeFloorGhs: number;
  momoFeeCapGhs: number;
  gasCylinders: GasCylinderOption[];
};

const defaults: ServiceFeeConfig = {
  shopDeliveryFeeGhs: PAYOUT_CONFIG.PER_ORDER_BASE_FEE,
  gasDeliveryFeeGhs: 10,
  wellnessDeliveryFeeGhs: 15,
  staticDeliveryFeeGhs: 8,
  staticShoppingFeeGhs: 10,
  momoFeePct: 3,
  momoFeeFloorGhs: 1,
  momoFeeCapGhs: 20,
  gasCylinders: DEFAULT_GAS_CYLINDERS,
};

const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;

/** Resolve customer-facing service fees from admin Settings. */
export const resolveServiceFeeConfig = async (): Promise<ServiceFeeConfig> => {
  const s = await Settings.findOne()
    .select(
      "defaultDeliveryFee gasDeliveryFeeGhs wellnessDeliveryFeeGhs staticDeliveryFeeGhs staticShoppingFeeGhs momoFeePct momoFeeFloorGhs momoFeeCapGhs gasCylinderPricesGhs"
    )
    .lean();
  const row = s as any;
  const parsedCylinders = normalizeGasCylinders(row?.gasCylinderPricesGhs);
  return {
    shopDeliveryFeeGhs: num(row?.defaultDeliveryFee, defaults.shopDeliveryFeeGhs),
    gasDeliveryFeeGhs: num(row?.gasDeliveryFeeGhs, defaults.gasDeliveryFeeGhs),
    wellnessDeliveryFeeGhs: num(row?.wellnessDeliveryFeeGhs, defaults.wellnessDeliveryFeeGhs),
    staticDeliveryFeeGhs: num(row?.staticDeliveryFeeGhs, defaults.staticDeliveryFeeGhs),
    staticShoppingFeeGhs: num(row?.staticShoppingFeeGhs, defaults.staticShoppingFeeGhs),
    momoFeePct: num(row?.momoFeePct, defaults.momoFeePct),
    momoFeeFloorGhs: num(row?.momoFeeFloorGhs, defaults.momoFeeFloorGhs),
    momoFeeCapGhs: num(row?.momoFeeCapGhs, defaults.momoFeeCapGhs),
    gasCylinders: parsedCylinders.length > 0 ? parsedCylinders : DEFAULT_GAS_CYLINDERS,
  };
};
