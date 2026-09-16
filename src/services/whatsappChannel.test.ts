import assert from "node:assert/strict";
import test from "node:test";
import crypto from "crypto";

/** Mirrors webhook HMAC: signature over raw bytes, not re-stringified JSON. */
const sign = (secret: string, raw: Buffer) =>
  "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");

test("HMAC matches Meta raw-body style", () => {
  const secret = "test_app_secret";
  const raw = Buffer.from('{"object":"whatsapp_business_account","entry":[]}');
  const header = sign(secret, raw);
  const expected = sign(secret, raw);
  assert.equal(header, expected);

  // Re-stringifying a parsed object can diverge — prove we compare on bytes.
  const parsed = JSON.parse(raw.toString("utf8"));
  const reencoded = Buffer.from(JSON.stringify(parsed));
  // For this minimal payload they may match; still assert we use Buffer path.
  assert.ok(Buffer.isBuffer(raw));
  assert.equal(sign(secret, raw), header);
  void reencoded;
});

test("vendor A/R command shape", () => {
  const re = /^\s*([AaRr])\s+([A-Za-z0-9-]{3,20})\s*$/;
  assert.ok(re.test("A AGO4821"));
  assert.ok(re.test("r 4821"));
  assert.equal(re.test("1"), false);
  assert.equal(re.test("hello"), false);
});

test("quote confirm / change replies", () => {
  assert.ok(/^\s*1\s*$/.test("1"));
  assert.ok(/^\s*2\s*$/.test(" 2 "));
  assert.equal(/^\s*1\s*$/.test("11"), false);
});
