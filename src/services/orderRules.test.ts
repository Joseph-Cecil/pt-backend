import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedUntilPriced, canShopTransition, isAwaitingShop } from "../utils/orderStatus";
import { cancellationQuoteFor, customerCanCancelOrder } from "./orderLifecycle";
import { sanitizeMenuItems } from "../utils/menuItems";
import { orderForStaff } from "../utils/orderView";
import { availableFromMenu, priceFromMenu, priceNewCart } from "./menuPricing";
import { isSoldOut, shopUnavailableReason } from "./shopAvailability";

const now = new Date("2026-01-10T12:00:00Z");
const later = new Date("2026-01-10T18:00:00Z");
const earlier = new Date("2026-01-10T06:00:00Z");

test("an order the rider saw first is still waiting for the shop", () => {
  assert.equal(isAwaitingShop({ status: "seen" }), true);
  assert.equal(isAwaitingShop({ status: "seen", acceptedAt: now }), false);
  assert.equal(isAwaitingShop({ status: "seen", statusHistory: [{ status: "received" }] }), false);
  assert.equal(isAwaitingShop({ status: "outForDelivery" }), false);
});

test("the shop can accept or reject after 'seen' only if it had not accepted", () => {
  assert.equal(canShopTransition("seen", "received", true), true);
  assert.equal(canShopTransition("seen", "rejected", true), true);
  assert.equal(canShopTransition("seen", "received"), false);
  assert.equal(canShopTransition("received", "rejected", false), false);
});

test("the customer can cancel for a full refund while the shop has not accepted", () => {
  const order = { status: "seen", totalAmount: 40, deliveryFee: 8, tipGhs: 2 };
  assert.equal(customerCanCancelOrder(order), true);
  assert.equal(cancellationQuoteFor(order).refundGhs, 50);
  assert.equal(customerCanCancelOrder({ ...order, acceptedAt: now }), false);
});

test("unpriced custom items stop hand-over and payment, but never strand a paid order", () => {
  for (const to of ["readyForPickup", "outForDelivery", "paid"]) {
    assert.equal(blockedUntilPriced(true, to), true);
    assert.equal(blockedUntilPriced(false, to), false);
  }
  assert.equal(blockedUntilPriced(true, "delivered"), false);
  assert.equal(blockedUntilPriced(true, "seen"), false);
});

test("sold out lasts until its end time, or until the shop changes it", () => {
  assert.equal(isSoldOut({ soldOut: true }, now), true);
  assert.equal(isSoldOut({ soldOut: true, soldOutUntil: later }, now), true);
  assert.equal(isSoldOut({ soldOut: true, soldOutUntil: earlier }, now), false);
  assert.equal(isSoldOut({ soldOut: false, soldOutUntil: later }, now), false);
});

test("closed, disabled and unverified shops can't take orders", () => {
  assert.equal(shopUnavailableReason({ verified: true, isOpen: true }), null);
  assert.equal(shopUnavailableReason({ verified: true }), null);
  assert.ok(shopUnavailableReason({ verified: true, isOpen: false }));
  assert.ok(shopUnavailableReason({ verified: true, disabled: true }));
  assert.ok(shopUnavailableReason({ verified: false }));
});

const menu = [
  { _id: "a", name: "Rice", price: 30 },
  { _id: "b", name: "Beans", price: 20, soldOut: true },
];

test("prices come from the menu, whatever the client sends", () => {
  const sent = [{ menuItemId: "a", quantity: 2, price: 0.01, name: "Free rice" }];
  assert.deepEqual(priceFromMenu(menu, sent).items, [
    { menuItemId: "a", name: "Rice", quantity: 2, price: 30 },
  ]);
  assert.deepEqual(priceNewCart(menu, sent), {
    items: [{ menuItemId: "a", name: "Rice", quantity: 2, price: 30 }],
    subtotal: 60,
  });
});

test("a new cart is refused for bad quantities, unknown items and sold-out items", () => {
  for (const quantity of [0, -1, 1.5, 101, "x"]) {
    assert.ok("error" in priceNewCart(menu, [{ menuItemId: "a", quantity }]));
  }
  assert.ok("error" in priceNewCart(menu, [{ menuItemId: "zzz", quantity: 1 }]));
  assert.ok("error" in priceNewCart(menu, [{ menuItemId: "b", quantity: 1 }]));
});

test("a saved cart keeps what is available and names what is not", () => {
  const result = availableFromMenu(menu, [
    { menuItemId: "a", quantity: 1 },
    { menuItemId: "b", quantity: 1 },
    { menuItemId: "gone", quantity: 1, name: "Kenkey" },
  ]);
  assert.deepEqual(result.items.map((i) => i.name), ["Rice"]);
  assert.deepEqual(result.leftOut, ["Beans", "Kenkey"]);
  assert.equal(result.onMenu, 2);
});

test("menu items keep their id and sales count when the shop saves", () => {
  const stored = [
    { _id: "1", name: "Rice", soldCount30d: 7 },
    { _id: "2", name: "Beans", soldCount30d: 3 },
  ];
  const saved = sanitizeMenuItems(
    [
      { _id: "1", name: "Jollof rice", price: 30 },
      { name: "beans ", price: 20 },
      { _id: "someone-elses", name: "Kenkey", price: 5 },
    ],
    stored,
    now
  ) as any[];
  assert.equal(saved[0]._id, "1");
  assert.equal(saved[0].soldCount30d, 7);
  assert.equal(saved[1]._id, "2");
  assert.equal(saved[2]._id, undefined);
});

test("two rows never share one id, and a renamed item keeps its own", () => {
  const stored = [{ _id: "1", name: "Rice" }];
  const twice = sanitizeMenuItems([{ _id: "1", name: "Rice" }, { _id: "1", name: "Rice" }], stored) as any[];
  assert.equal(twice[0]._id, "1");
  assert.equal(twice[1]._id, undefined);
  // The new "Rice" row must not take the id of the renamed one below it.
  const renamed = sanitizeMenuItems([{ name: "Rice" }, { _id: "1", name: "Fried rice" }], stored) as any[];
  assert.equal(renamed[0]._id, undefined);
  assert.equal(renamed[1]._id, "1");
});

test("'sold out until tonight' survives a save, and an expired one does not return", () => {
  const until = (soldOutUntil: Date) =>
    (sanitizeMenuItems([{ _id: "1", name: "Rice", soldOut: "true" }], [
      { _id: "1", name: "Rice", soldOut: true, soldOutUntil },
    ], now) as any[])[0].soldOutUntil;
  assert.deepEqual(until(later), later);
  assert.equal(until(earlier), null);
});

test("shops and riders see only the customer's name and phone", () => {
  const view = orderForStaff({
    _id: "o",
    user: { _id: "u", name: "Ama", phoneNumber: "024", email: "a@b.c", fcmToken: "t", role: "customer" },
  });
  assert.deepEqual(view.user, { _id: "u", name: "Ama", phoneNumber: "024" });
  assert.equal(orderForStaff({ user: "just-an-id" }).user, "just-an-id");
});
