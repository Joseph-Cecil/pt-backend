import { test } from "node:test";
import assert from "assert/strict";
import { phoneLookupVariants, toE164Gh, toLocalGh } from "./phone";
import { generateOtp, hashOtp, otpEquals } from "./otpCrypto";
import { OTP_MAX_ATTEMPTS, OTP_PER_IP_MAX, OTP_PER_NUMBER_MAX } from "../config/otp";
import { otpSendSchema, otpVerifySchema } from "../middleware/validation";
import { isStaffRole } from "../models/user";

test("Ghana numbers normalise to E.164", () => {
  assert.equal(toE164Gh("0245128890"), "+233245128890");
  assert.equal(toE164Gh("24 512 8890"), "+233245128890");
  assert.equal(toE164Gh("+233245128890"), "+233245128890");
  assert.equal(toE164Gh("233245128890"), "+233245128890");
  assert.equal(toE164Gh("not-a-number"), null);
  assert.equal(toLocalGh("+233245128890"), "0245128890");
});

test("lookup variants cover local and E.164 forms", () => {
  const variants = phoneLookupVariants("0245128890");
  assert.ok(variants.includes("+233245128890"));
  assert.ok(variants.includes("0245128890"));
  assert.ok(variants.includes("245128890"));
});

test("OTP hash is 6 digits and compared in constant time", () => {
  const code = generateOtp();
  assert.match(code, /^\d{6}$/);
  const digest = hashOtp(code);
  assert.equal(otpEquals(code, digest), true);
  assert.equal(otpEquals("000000", digest) && code !== "000000" ? false : otpEquals(code, digest), true);
  assert.equal(otpEquals("999999" === code ? "000000" : "999999", digest), false);
});

test("OTP send/verify schemas", () => {
  assert.equal(otpSendSchema.parse({ whatsappNumber: "0245128890" }).channel, undefined);
  assert.equal(otpVerifySchema.parse({ whatsappNumber: "0245128890", code: "123456" }).code, "123456");
  assert.throws(() => otpVerifySchema.parse({ whatsappNumber: "0245128890", code: "12" }));
});

test("rate-limit constants match the work order", () => {
  assert.equal(OTP_PER_NUMBER_MAX, 3);
  assert.equal(OTP_PER_IP_MAX, 10);
  assert.equal(OTP_MAX_ATTEMPTS, 5);
});

test("staff roles require password login", () => {
  assert.equal(isStaffRole("customer"), false);
  assert.equal(isStaffRole("shop_owner"), true);
  assert.equal(isStaffRole("superadmin"), true);
});
