import assert from "node:assert/strict";
import test from "node:test";
import {
  shopStatusPreview,
  templateForShopStatus,
  wellnessSafePreview,
} from "./whatsappPreview";

test("wellness preview never includes item names", () => {
  const p = wellnessSafePreview({ trackingId: "WEL-ABC" });
  assert.match(p, /wellness/i);
  assert.match(p, /WEL-ABC/);
  assert.doesNotMatch(p, /viagra|condom|pill/i);
});

test("shop status maps to Meta template names", () => {
  assert.equal(templateForShopStatus("received"), "ago_order_accepted");
  assert.equal(templateForShopStatus("seen"), "ago_rider_assigned");
  assert.equal(templateForShopStatus("outForDelivery"), "ago_on_the_road");
  assert.equal(templateForShopStatus("delivered"), "ago_delivered");
  assert.equal(templateForShopStatus("preparing"), null);
});

test("shop status preview uses short order code", () => {
  assert.match(shopStatusPreview("delivered", "A1B2C3"), /A1B2C3/);
  assert.match(shopStatusPreview("outForDelivery", "A1B2C3"), /dey come/i);
});
