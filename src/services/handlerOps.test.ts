import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStageSplits } from "./handlerOps";

test("stage splits average wait-at-shop from arrived→pickedUp", () => {
  const base = new Date("2026-09-14T10:00:00Z");
  const orders = [
    {
      acceptedAt: base,
      arrivedAtShopAt: new Date(base.getTime() + 5 * 60000),
      pickedUpAt: new Date(base.getTime() + 14 * 60000),
      arrivedAtCustomerAt: new Date(base.getTime() + 24 * 60000),
      deliveredAt: new Date(base.getTime() + 27 * 60000),
    },
  ];
  const s = computeStageSplits(orders);
  assert.equal(s.sampleCount, 1);
  assert.equal(s.avgWaitAtShopMin, 9);
  assert.equal(s.avgOnRoadMin, 10);
  assert.equal(s.avgFindingCustomerMin, 3);
});
