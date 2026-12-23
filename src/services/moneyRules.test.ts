import { test } from "node:test";
import assert from "node:assert/strict";
import { applyConfirmedPrices, orderGrandTotal } from "./customPrices";
import { maxGasFillGhs, settingsError } from "./settingsLimits";
import { isLockedToRider } from "../utils/settled";
import Settings from "../models/settings";
import { PAYOUT_CONFIG } from "../config/payoutConfig";

const cart = () => [
  { menuItemId: "m", name: "Rice", price: 30, quantity: 1, isCustom: false },
  { menuItemId: "custom-1", name: "Bread", price: 10, quantity: 2, isCustom: true },
  { menuItemId: "custom-2", name: "Milk", price: 5, quantity: 1, isCustom: true },
];

test("the total keeps the tip when prices are confirmed", () => {
  assert.equal(orderGrandTotal({ items: 55, deliveryFee: 8, serviceFee: 0, tipGhs: 5 }), 68);
  assert.equal(orderGrandTotal({ items: 55 }), 55);
});

test("confirming one of two custom items keeps the order waiting", () => {
  const items = cart();
  const first = applyConfirmedPrices(items, [{ menuItemId: "custom-1", price: 12 }], true);
  assert.deepEqual(first, { subtotal: 59, stillWaiting: true });
  const second = applyConfirmedPrices(items, [{ menuItemId: "custom-2", price: 6 }], true);
  assert.deepEqual(second, { subtotal: 60, stillWaiting: false });
});

test("correcting a price later does not make the order wait again", () => {
  const result = applyConfirmedPrices(cart(), [{ menuItemId: "custom-1", price: 12 }], false);
  assert.ok(!("error" in result) && result.stillWaiting === false);
});

test("bad or missing prices are refused and change nothing", () => {
  const items = cart();
  assert.ok("error" in applyConfirmedPrices(items, [], true));
  assert.ok("error" in applyConfirmedPrices(items, [{ menuItemId: "m", price: 1 }], true));
  assert.ok(
    "error" in
      applyConfirmedPrices(
        items,
        [{ menuItemId: "custom-1", price: 12 }, { menuItemId: "custom-2", price: -1 }],
        true
      )
  );
  assert.deepEqual(items, cart());
});

test("admin settings refuse impossible shares and delivery fees", () => {
  assert.equal(settingsError({ deliveryFeePercentage: 60, defaultDeliveryFee: 8 }), null);
  assert.equal(settingsError({}), null);
  assert.ok(settingsError({ deliveryFeePercentage: 900 }));
  assert.ok(settingsError({ mobileMoneyFeeSharePercentage: -1 }));
  assert.ok(settingsError({ momoFeePct: NaN }));
  assert.ok(settingsError({ defaultDeliveryFee: 0 }));
  assert.ok(settingsError({ defaultDeliveryFee: 31 }));
  assert.ok(settingsError({ staticDeliveryFeeGhs: 31 }));
});

test("a gas fill is capped, with room for the app's default fill on small cylinders", () => {
  assert.equal(maxGasFillGhs(25), 500);
  assert.equal(maxGasFillGhs(450), 900);
});

test("new settings start at the same delivery fee the app charges without them", () => {
  assert.equal(new Settings().defaultDeliveryFee, PAYOUT_CONFIG.PER_ORDER_BASE_FEE);
});

test("only finished jobs that have a rider are locked to that rider", () => {
  assert.equal(isLockedToRider({ status: "delivered", deliveryPersonnel: "r" }), true);
  assert.equal(isLockedToRider({ status: "completed", deliveryPersonnel: "r" }), true);
  assert.equal(isLockedToRider({ status: "delivered", deliveryPersonnel: null }), false);
  assert.equal(isLockedToRider({ status: "seen", deliveryPersonnel: "r" }), false);
});
