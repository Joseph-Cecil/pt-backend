import assert from "node:assert/strict";
import test from "node:test";
import { originAllowed } from "../middleware/csrfOrigin";

test("CSRF origin allow-list matches Origin header", () => {
  const allowed = ["https://agodeliver.com", "http://localhost:5173"];
  assert.equal(originAllowed("https://agodeliver.com", undefined, allowed), true);
  assert.equal(originAllowed("https://evil.example", undefined, allowed), false);
});

test("CSRF falls back to Referer origin", () => {
  const allowed = ["https://agodeliver.com"];
  assert.equal(
    originAllowed(undefined, "https://agodeliver.com/checkout", allowed),
    true
  );
  assert.equal(originAllowed(undefined, "https://evil.example/", allowed), false);
  assert.equal(originAllowed(undefined, undefined, allowed), false);
});
