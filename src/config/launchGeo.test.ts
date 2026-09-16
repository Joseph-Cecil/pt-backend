import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteFeeBySlug, FEE_MIN_GHS, FEE_MAX_GHS, FEE_MATRIX_GHS } from "./launchGeo";

test("same-area fee is the ₵8 floor", () => {
  assert.equal(quoteFeeBySlug("palas-town", "palas-town"), FEE_MIN_GHS);
});

test("in-cluster hops stay inside ₵8–30", () => {
  for (const from of Object.keys(FEE_MATRIX_GHS)) {
    for (const to of Object.keys(FEE_MATRIX_GHS[from])) {
      const fee = quoteFeeBySlug(from, to);
      assert.ok(fee != null);
      assert.ok(fee >= FEE_MIN_GHS && fee <= FEE_MAX_GHS);
    }
  }
});

test("unknown or cross-cluster pair is not serviceable", () => {
  assert.equal(quoteFeeBySlug("palas-town", "tema"), null);
  assert.equal(quoteFeeBySlug("kumasi", "palas-town"), null);
});
