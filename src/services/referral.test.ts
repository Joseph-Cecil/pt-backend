import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFromCadence } from "./scheduledOrders";
import {
  REFERRALS_PER_FREE_DELIVERY,
  DEFAULT_REFERRAL_FIRST_ORDER_DISCOUNT_PCT,
  computeReferralFirstOrderDeliveryFee,
  clampDiscountPct,
} from "./referral";

test("referral rule: 2 delivered referrals per free delivery, 50% default referee discount", () => {
  assert.equal(REFERRALS_PER_FREE_DELIVERY, 2);
  assert.equal(DEFAULT_REFERRAL_FIRST_ORDER_DISCOUNT_PCT, 50);
  assert.deepEqual(computeReferralFirstOrderDeliveryFee(10, 50), { finalFee: 5, discountGhs: 5 });
  assert.deepEqual(computeReferralFirstOrderDeliveryFee(15, 25), { finalFee: 11.25, discountGhs: 3.75 });
  assert.deepEqual(computeReferralFirstOrderDeliveryFee(10, 0), { finalFee: 10, discountGhs: 0 });
  assert.deepEqual(computeReferralFirstOrderDeliveryFee(10, 100), { finalFee: 0, discountGhs: 10 });
  assert.equal(clampDiscountPct(150), 100);
  assert.equal(clampDiscountPct(-10), 0);
});

test("weekly cadence advances to the next matching weekday", () => {
  // Thursday 10 Sep 2026; ask for Monday (1)
  const from = new Date("2026-09-10T12:00:00");
  const next = nextFromCadence("weekly", from, [1], undefined, "12:30");
  assert.equal(next.getDay(), 1);
  assert.ok(next > from);
  assert.equal(next.getHours(), 12);
  assert.equal(next.getMinutes(), 30);
});
