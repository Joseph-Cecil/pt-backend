import { test } from "node:test";
import assert from "node:assert/strict";
import { cancellationQuoteFor, customerCanCancelOrder, LOYALTY_EVERY_N } from "./orderLifecycle";

test("full refund before the vendor accepts", () => {
  const q = cancellationQuoteFor({
    status: "pending",
    totalAmount: 40,
    deliveryFee: 8,
    tipGhs: 2,
  });
  assert.equal(q.vendorAccepted, false);
  assert.equal(q.refundGhs, 50);
  assert.equal(q.itemsRefundGhs, 40);
  assert.equal(q.deliveryRefundGhs, 8);
});

test("after accept, vendor items stay; delivery refunded until collected", () => {
  const q = cancellationQuoteFor({
    status: "preparing",
    totalAmount: 40,
    deliveryFee: 8,
    tipGhs: 2,
  });
  assert.equal(q.vendorAccepted, true);
  assert.equal(q.itemsRefundGhs, 0);
  assert.equal(q.deliveryRefundGhs, 8);
  assert.equal(q.refundGhs, 10);
});

test("after rider collects, delivery is not refunded", () => {
  const q = cancellationQuoteFor({
    status: "outForDelivery",
    totalAmount: 40,
    deliveryFee: 8,
    tipGhs: 2,
  });
  assert.equal(q.riderCollected, true);
  assert.equal(q.deliveryRefundGhs, 0);
});

test("customer can cancel freely until the shop accepts", () => {
  assert.equal(customerCanCancelOrder({ status: "pending" }), true);
  assert.equal(customerCanCancelOrder({ status: "placed" }), true);
  assert.equal(customerCanCancelOrder({}), true);
  assert.equal(customerCanCancelOrder({ status: "received" }), false);
  assert.equal(customerCanCancelOrder({ status: "preparing" }), false);
  assert.equal(customerCanCancelOrder({ status: "readyForPickup" }), false);
  assert.equal(customerCanCancelOrder({ status: "outForDelivery" }), false);
});

test("customer cancel stays open while custom prices are unconfirmed", () => {
  assert.equal(customerCanCancelOrder({ status: "received", awaitingPriceConfirmation: true }), true);
  assert.equal(customerCanCancelOrder({ status: "preparing", awaitingPriceConfirmation: true }), true);
  // The exception never overrides a finished order.
  assert.equal(customerCanCancelOrder({ status: "delivered", awaitingPriceConfirmation: true }), false);
  assert.equal(customerCanCancelOrder({ status: "paid", awaitingPriceConfirmation: true }), false);
  assert.equal(customerCanCancelOrder({ status: "cancelled" }), false);
  assert.equal(customerCanCancelOrder({ status: "rejected" }), false);
});

test("quote refunds items in full while custom prices are unconfirmed", () => {
  const q = cancellationQuoteFor({
    status: "received",
    totalAmount: 40,
    deliveryFee: 8,
    tipGhs: 2,
    awaitingPriceConfirmation: true,
  });
  assert.equal(q.vendorAccepted, true);
  assert.equal(q.awaitingPriceConfirmation, true);
  assert.equal(q.itemsRefundGhs, 40);
  assert.equal(q.refundGhs, 50);
});

test("loyalty ticks every fifth delivered order", () => {
  assert.equal(LOYALTY_EVERY_N, 5);
  assert.equal(5 % LOYALTY_EVERY_N, 0);
  assert.notEqual(4 % LOYALTY_EVERY_N, 0);
});
