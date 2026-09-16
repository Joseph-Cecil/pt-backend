import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFromCadence } from "./scheduledOrders";
import { REFERRAL_CREDIT_GHS } from "./referral";

test("referral credit is ₵10 each side", () => {
  assert.equal(REFERRAL_CREDIT_GHS, 10);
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
