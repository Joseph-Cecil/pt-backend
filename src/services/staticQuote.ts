import { FEE_MAX_GHS, FEE_MIN_GHS } from "../utils/deliveryFees";

export const roundMoney = (n: number) => Math.round(Number(n) * 100) / 100;

export const quoteStaticTotals = (input: {
  goodsEstimateGhs: number;
  shoppingFeeGhs: number;
  deliveryFeeGhs: number;
}) => {
  const goodsEstimateGhs = roundMoney(input.goodsEstimateGhs);
  const shoppingFeeGhs = roundMoney(input.shoppingFeeGhs);
  const deliveryFeeGhs = roundMoney(input.deliveryFeeGhs);
  if (![goodsEstimateGhs, shoppingFeeGhs, deliveryFeeGhs].every(Number.isFinite)) {
    throw Object.assign(new Error("Quote amounts must be numbers"), { status: 400 });
  }
  if (goodsEstimateGhs < 0 || shoppingFeeGhs < 0 || deliveryFeeGhs < 0) {
    throw Object.assign(new Error("Quote amounts cannot be negative"), { status: 400 });
  }
  if (deliveryFeeGhs < FEE_MIN_GHS || deliveryFeeGhs > FEE_MAX_GHS) {
    throw Object.assign(
      new Error(`Delivery fee must be between ₵${FEE_MIN_GHS} and ₵${FEE_MAX_GHS}`),
      { status: 400 }
    );
  }
  return {
    goodsEstimateGhs,
    shoppingFeeGhs,
    deliveryFeeGhs,
    promoDiscountGhs: 0,
    totalGhs: roundMoney(goodsEstimateGhs + shoppingFeeGhs + deliveryFeeGhs),
  };
};
