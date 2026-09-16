import Settings from "../models/settings";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

export type ServiceFeeConfig = {
  shopDeliveryFeeGhs: number;
  gasDeliveryFeeGhs: number;
  wellnessDeliveryFeeGhs: number;
  staticDeliveryFeeGhs: number;
  staticShoppingFeeGhs: number;
  momoFeePct: number;
  momoFeeFloorGhs: number;
  momoFeeCapGhs: number;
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
};

const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;

/** Resolve customer-facing service fees from admin Settings. */
export const resolveServiceFeeConfig = async (): Promise<ServiceFeeConfig> => {
  const s = await Settings.findOne()
    .select(
      "defaultDeliveryFee gasDeliveryFeeGhs wellnessDeliveryFeeGhs staticDeliveryFeeGhs staticShoppingFeeGhs momoFeePct momoFeeFloorGhs momoFeeCapGhs"
    )
    .lean();
  const row = s as any;
  return {
    shopDeliveryFeeGhs: num(row?.defaultDeliveryFee, defaults.shopDeliveryFeeGhs),
    gasDeliveryFeeGhs: num(row?.gasDeliveryFeeGhs, defaults.gasDeliveryFeeGhs),
    wellnessDeliveryFeeGhs: num(row?.wellnessDeliveryFeeGhs, defaults.wellnessDeliveryFeeGhs),
    staticDeliveryFeeGhs: num(row?.staticDeliveryFeeGhs, defaults.staticDeliveryFeeGhs),
    staticShoppingFeeGhs: num(row?.staticShoppingFeeGhs, defaults.staticShoppingFeeGhs),
    momoFeePct: num(row?.momoFeePct, defaults.momoFeePct),
    momoFeeFloorGhs: num(row?.momoFeeFloorGhs, defaults.momoFeeFloorGhs),
    momoFeeCapGhs: num(row?.momoFeeCapGhs, defaults.momoFeeCapGhs),
  };
};
