import assert from "node:assert/strict";
import test from "node:test";
import { quoteBinFeeGhs, BIN_FEE_MIN_GHS, BIN_FEE_MAX_GHS } from "../config/binFees";

test("bin bag fees sit in the ₵5–30 band", () => {
  assert.equal(quoteBinFeeGhs({ loadType: "bags", bagCount: 1 }), 8);
  assert.equal(quoteBinFeeGhs({ loadType: "bags", bagCount: 3 }), 12);
  assert.equal(quoteBinFeeGhs({ loadType: "bags", bagCount: 5 }), 18);
  assert.equal(quoteBinFeeGhs({ loadType: "bags", bagCount: 10 }), 24);
  assert.equal(quoteBinFeeGhs({ loadType: "full_skip" }), 25);
});

test("missed-us and evening add small surcharge without exceeding cap", () => {
  const missed = quoteBinFeeGhs({
    loadType: "bags",
    bagCount: 1,
    window: "missed_us",
  });
  assert.equal(missed, 11);
  const big = quoteBinFeeGhs({
    loadType: "full_skip",
    window: "missed_us",
  });
  assert.ok(big >= BIN_FEE_MIN_GHS);
  assert.ok(big <= BIN_FEE_MAX_GHS);
  assert.equal(big, 28);
});
