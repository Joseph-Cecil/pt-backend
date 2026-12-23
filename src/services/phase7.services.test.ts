import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteStaticTotals } from "./staticQuote";
import { quoteMomoFeeGhsSync, isCashOutType, normalizeMomoNetwork } from "./momoFee";
import { canCoverCashOut } from "./float";
import { redactWellnessForList, riderShareOfDeliveryFees } from "./wellnessDiscretion";

test("static quote totals goods + shopping + delivery", () => {
  const q = quoteStaticTotals({
    goodsEstimateGhs: 45.5,
    shoppingFeeGhs: 10,
    deliveryFeeGhs: 8,
  });
  assert.equal(q.totalGhs, 63.5);
});

test("static quote takes any delivery fee the admin can set, ₵1–₵30", () => {
  const quote = (deliveryFeeGhs: number) =>
    quoteStaticTotals({ goodsEstimateGhs: 10, shoppingFeeGhs: 10, deliveryFeeGhs });
  assert.equal(quote(5).totalGhs, 25);
  assert.throws(() => quote(0.5));
  assert.throws(() => quote(31));
});

test("momo fee is 3% floored at ₵1 and capped at ₵20", () => {
  assert.equal(quoteMomoFeeGhsSync(500), 15);
  assert.equal(quoteMomoFeeGhsSync(10), 1);
  assert.equal(quoteMomoFeeGhsSync(2000), 20);
});

test("network names Telecel/AT map from Vodafone/AirtelTigo", () => {
  assert.equal(normalizeMomoNetwork("Vodafone"), "Telecel");
  assert.equal(normalizeMomoNetwork("AirtelTigo"), "AT");
  assert.equal(normalizeMomoNetwork("MTN"), "MTN");
  assert.ok(isCashOutType("withdraw"));
  assert.ok(isCashOutType("cashout"));
});

test("cash-out is refused when agent float is below the amount", () => {
  assert.equal(canCoverCashOut(200, 500), false);
  assert.equal(canCoverCashOut(500, 500), true);
  assert.equal(canCoverCashOut(0, 1), false);
});

test("wellness list projection strips items, notes, and custom request", () => {
  const redacted = redactWellnessForList({
    trackingId: "WEL-1",
    totalAmount: 40,
    items: [{ productName: "secret", quantity: 2 }],
    customRequest: "do not list",
    notes: "gate code",
  });
  assert.equal("items" in redacted, false);
  assert.equal("customRequest" in redacted, false);
  assert.equal("notes" in redacted, false);
  assert.equal(redacted.itemCount, 1);
  assert.equal(redacted.contentsRedacted, true);
  assert.equal(redacted.hasCustomRequest, true);
  assert.equal(redacted.totalAmount, 40);
});

test("gas and wellness rider payout uses 60% of the delivery fee", () => {
  assert.equal(riderShareOfDeliveryFees(10, 0.6), 6);
  assert.equal(riderShareOfDeliveryFees(15, 0.6), 9);
  assert.equal(riderShareOfDeliveryFees(8, 0.6), 4.8);
});
