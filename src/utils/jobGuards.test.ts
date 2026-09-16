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
    email: "a@b.com",
    password: "password1",
    role: "superadmin",
  });
  assert.equal("role" in parsed, false);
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

test("zod registerSchema rejects invalid email", () => {
  assert.throws(() => registerSchema.parse({ email: "nope", password: "password1" }), z.ZodError);
});
