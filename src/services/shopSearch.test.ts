import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBuyFrom, prependSponsored } from "./shopSearch";

test("buyFrom defaults to same neighbourhood", () => {
  assert.equal(parseBuyFrom(undefined), "same");
  assert.equal(parseBuyFrom("same"), "same");
  assert.equal(parseBuyFrom("any"), "any");
  assert.deepEqual(parseBuyFrom("abc123"), { areaId: "abc123" });
});

test("sponsored shop is labelled and moved to the front", () => {
  const rows = [
    { _id: "a", restaurantName: "Auntie" },
    { _id: "b", restaurantName: "Melcom" },
  ];
  const out = prependSponsored(rows, { _id: "b", restaurantName: "Melcom" });
  assert.equal(out[0].sponsored, true);
  assert.equal(out[0]._id, "b");
  assert.equal(out[1].sponsored, false);
  assert.equal(prependSponsored(rows, null)[0].sponsored, false);
});
