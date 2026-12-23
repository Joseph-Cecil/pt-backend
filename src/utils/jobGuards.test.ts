import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  getMondaySundayRange,
  paidAmountAllowed,
  canMomoTransition,
  canStaticTransition,
  isJwtToken,
  isAssignedTo,
  isStaticOrderStatus,
} from "./jobGuards";
import { registerSchema } from "../middleware/validation";
import { phoneLookupVariants, toE164Gh, toLocalGh } from "./phone";

test("week range is Monday 00:00 through Sunday 23:59:59", () => {
  const wednesday = new Date("2026-09-16T15:00:00");
  const { start, end } = getMondaySundayRange(wednesday);
  assert.equal(start.getDay(), 1);
  assert.equal(start.getHours(), 0);
  assert.equal(end.getDay(), 0);
  assert.equal(end.getHours(), 23);
  assert.ok(end.getTime() - start.getTime() > 6 * 24 * 60 * 60 * 1000);
  assert.ok(end.getTime() - start.getTime() < 8 * 24 * 60 * 60 * 1000);
});

test("paidAmount must match grandTotal within 0.5", () => {
  assert.equal(paidAmountAllowed(54, 54), true);
  assert.equal(paidAmountAllowed(54, 54.4), true);
  assert.equal(paidAmountAllowed(54, 53.5), true);
  assert.equal(paidAmountAllowed(54, 60), false);
  assert.equal(paidAmountAllowed(undefined, 10), false);
});

test("MoMo cannot skip assigned → completed", () => {
  assert.equal(canMomoTransition("assigned", "in_progress"), true);
  assert.equal(canMomoTransition("assigned", "completed"), false);
  assert.equal(canMomoTransition("in_progress", "completed"), true);
});

test("static order status allow-list and transitions", () => {
  assert.equal(isStaticOrderStatus("seen"), true);
  assert.equal(isStaticOrderStatus("whatever"), false);
  assert.equal(canStaticTransition("pending", "seen"), true);
  assert.equal(canStaticTransition("pending", "delivered"), false);
  assert.equal(canStaticTransition("paid", "delivered"), true);
});

test("register schema never keeps a client-supplied role", () => {
  const parsed = registerSchema.parse({
    name: "Ama Serwaa",
    phoneNumber: "0245128890",
    password: "password1",
    role: "superadmin",
  });
  assert.equal("role" in parsed, false);
});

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

test("dummy cookie sentinel is not treated as a JWT", () => {
  assert.equal(isJwtToken("true"), false);
  assert.equal(isJwtToken("cookie"), false);
  assert.equal(isJwtToken("aaa.bbb.ccc"), true);
});

test("assignment comparison uses string ids", () => {
  assert.equal(isAssignedTo("abc", "abc"), true);
  assert.equal(isAssignedTo({ _id: "abc" }, "abc"), true);
  assert.equal(isAssignedTo("other", "abc"), false);
  assert.equal(isAssignedTo(null, "abc"), false);
});

test("zod registerSchema requires a name, a phone number and a strong password", () => {
  const base = { name: "Ama Serwaa", phoneNumber: "0245128890", password: "password1" };
  assert.throws(() => registerSchema.parse({ ...base, name: "" }), z.ZodError);
  assert.throws(() => registerSchema.parse({ phoneNumber: base.phoneNumber, password: base.password }), z.ZodError);
  assert.throws(() => registerSchema.parse({ ...base, phoneNumber: "12" }), z.ZodError);
  assert.throws(() => registerSchema.parse({ ...base, password: "short1" }), z.ZodError);
  assert.throws(() => registerSchema.parse({ ...base, password: "nodigits" }), z.ZodError);
  assert.throws(() => registerSchema.parse({ ...base, email: "nope" }), z.ZodError);
});
