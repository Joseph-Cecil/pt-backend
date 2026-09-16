import { test } from "node:test";
import assert from "node:assert/strict";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

test("vendor commission is 0% — shops keep full item sales", () => {
  assert.equal(PAYOUT_CONFIG.VENDOR_COMMISSION_PCT, 0);
});

test("shop net equals 100% of item sales", () => {
  const gross = 200;
  const commission = Math.round(gross * PAYOUT_CONFIG.VENDOR_COMMISSION_PCT * 100) / 100;
  const net = Math.round((gross - commission) * 100) / 100;
  assert.equal(commission, 0);
  assert.equal(net, 200);
});

test("weekly shop fee default is set", () => {
  assert.ok(PAYOUT_CONFIG.WEEKLY_SHOP_FEE_GHS > 0);
});
