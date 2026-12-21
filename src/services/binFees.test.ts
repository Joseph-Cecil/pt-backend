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
  assert.equal(quoteBinFeeGhs({ loadType: "bags", bagCount: 1, missedUs: true }), 11);
  const big = quoteBinFeeGhs({ loadType: "full_skip", missedUs: true });
  assert.ok(big >= BIN_FEE_MIN_GHS);
  assert.ok(big <= BIN_FEE_MAX_GHS);
  assert.equal(big, 28);
});

test("missed-us stacks with the evening window and stays capped", () => {
  assert.equal(
    quoteBinFeeGhs({ loadType: "bags", bagCount: 1, window: "evening", missedUs: true }),
    13
  );
  assert.equal(
    quoteBinFeeGhs({ loadType: "full_skip", window: "evening", missedUs: true }),
    BIN_FEE_MAX_GHS
  );
});

test("legacy missed_us window still adds the surcharge", () => {
  assert.equal(quoteBinFeeGhs({ loadType: "bags", bagCount: 1, window: "missed_us" }), 11);
});
