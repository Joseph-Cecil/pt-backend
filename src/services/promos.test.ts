import assert from "node:assert/strict";
import test from "node:test";
import { computePromoDiscount, normalizePromoCode, isPromoService } from "./promos";

test("promo discount is a percentage of the fee, rounded to pesewas", () => {
  assert.deepEqual(computePromoDiscount(8, 50), { finalFee: 4, discountGhs: 4 });
  assert.deepEqual(computePromoDiscount(15, 10), { finalFee: 13.5, discountGhs: 1.5 });
  assert.deepEqual(computePromoDiscount(7, 33), { finalFee: 4.69, discountGhs: 2.31 });
});

test("100% promo makes delivery free and never goes negative", () => {
  assert.deepEqual(computePromoDiscount(12, 100), { finalFee: 0, discountGhs: 12 });
  assert.deepEqual(computePromoDiscount(12, 150), { finalFee: 0, discountGhs: 12 });
  assert.deepEqual(computePromoDiscount(0, 50), { finalFee: 0, discountGhs: 0 });
});

test("promo codes normalize and services are whitelisted", () => {
  assert.equal(normalizePromoCode("  ago50 "), "AGO50");
  assert.equal(normalizePromoCode(undefined), "");
  assert.ok(isPromoService("bin"));
  assert.ok(!isPromoService("momo"));
});
