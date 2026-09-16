import { test } from "node:test";
import assert from "node:assert/strict";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

test("admin banner: no shop commission skim; delivery platform share stays 40%", () => {
  const itemSales = 1000;
  const deliveryFees = 80;
  const shopCommission = Math.round(itemSales * PAYOUT_CONFIG.VENDOR_COMMISSION_PCT * 100) / 100;
  const deliveryEarnings =
    Math.round(deliveryFees * (1 - PAYOUT_CONFIG.DELIVERY_SHARE_PCT) * 100) / 100;
  assert.equal(shopCommission, 0);
  assert.equal(deliveryEarnings, 32);
  assert.equal(PAYOUT_CONFIG.DELIVERY_SHARE_PCT, 0.6);
  assert.equal(PAYOUT_CONFIG.MM_SHARE_PCT, 0.6);
  assert.equal(PAYOUT_CONFIG.PER_ORDER_BASE_FEE, 8);
  assert.ok(PAYOUT_CONFIG.WEEKLY_SHOP_FEE_GHS > 0);
});
