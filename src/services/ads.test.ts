import { test } from "node:test";
import assert from "node:assert/strict";
import { AD_RATE_CARD_GHS } from "../config/adRates";
import {
  areaMatchesServe,
  deriveCampaignStatus,
  eligibleForWhatsAppBlast,
  isServable,
  normalizeCampaignArea,
  pickServedCampaign,
  priceForPlacement,
  rangesOverlap,
  slotTakenBy,
  upcomingWeeks,
} from "./ads";

test("rate card is ₵150 / ₵400 / ₵250", () => {
  assert.equal(AD_RATE_CARD_GHS.shop_list, 150);
  assert.equal(AD_RATE_CARD_GHS.home_plate, 400);
  assert.equal(AD_RATE_CARD_GHS.whatsapp_blast, 250);
  assert.equal(priceForPlacement("shop_list"), 150);
});

test("home plate has no area; shop list requires one", () => {
  const home = normalizeCampaignArea("home_plate", "Madina");
  assert.equal(home.ok, true);
  if (home.ok) assert.equal(home.area, null);
  assert.equal(normalizeCampaignArea("shop_list", "Madina").ok, true);
  assert.equal(normalizeCampaignArea("shop_list", "").ok, false);
});

test("slot occupancy is paid overlap in the same placement and area", () => {
  const week = upcomingWeeks(1, new Date("2026-09-14T12:00:00"))[0];
  const paid = {
    placement: "shop_list" as const,
    area: "Palas Town",
    startsAt: week.weekStart,
    endsAt: week.weekEnd,
    paymentStatus: "paid",
    status: "scheduled",
  };
  const unpaid = { ...paid, paymentStatus: "unpaid" };
  assert.ok(slotTakenBy(week.weekStart, week.weekEnd, "shop_list", "Palas Town", [paid]));
  assert.equal(
    slotTakenBy(week.weekStart, week.weekEnd, "shop_list", "Palas Town", [unpaid]),
    null
  );
  assert.equal(
    slotTakenBy(week.weekStart, week.weekEnd, "shop_list", "Tesano", [paid]),
    null
  );
  assert.equal(
    slotTakenBy(week.weekStart, week.weekEnd, "home_plate", null, [paid]),
    null
  );
});

test("serve requires paid running window and blast opt-in", () => {
  const now = new Date("2026-09-16T10:00:00");
  const running = {
    placement: "whatsapp_blast" as const,
    area: null,
    startsAt: new Date("2026-09-14T00:00:00"),
    endsAt: new Date("2026-09-20T23:59:59"),
    paymentStatus: "paid",
    status: "running",
  };
  assert.equal(
    isServable(running, {
      placement: "whatsapp_blast",
      now,
      whatsappVendorOffers: true,
    }),
    true
  );
  assert.equal(
    isServable(running, {
      placement: "whatsapp_blast",
      now,
      whatsappVendorOffers: false,
    }),
    false
  );
  assert.equal(eligibleForWhatsAppBlast({ whatsappVendorOffers: true }), true);
  assert.equal(eligibleForWhatsAppBlast({ whatsappVendorOffers: false }), false);
  assert.equal(eligibleForWhatsAppBlast(undefined), false);
});

test("area-specific ads do not leak to another neighbourhood", () => {
  assert.equal(areaMatchesServe(null, "Palas Town"), true);
  assert.equal(areaMatchesServe("Palas Town", "Palas Town"), true);
  assert.equal(areaMatchesServe("Palas Town", "Tesano"), false);
  assert.equal(areaMatchesServe("Palas Town", ""), false);
});

test("derived status follows payment and dates, and paused sticks", () => {
  const base = {
    paymentStatus: "paid",
    status: "scheduled",
    startsAt: new Date("2026-09-14T00:00:00"),
    endsAt: new Date("2026-09-20T23:59:59"),
  };
  assert.equal(deriveCampaignStatus(base, new Date("2026-09-16")), "running");
  assert.equal(deriveCampaignStatus(base, new Date("2026-09-10")), "scheduled");
  assert.equal(deriveCampaignStatus(base, new Date("2026-09-22")), "ended");
  assert.equal(
    deriveCampaignStatus({ ...base, status: "paused" }, new Date("2026-09-16")),
    "paused"
  );
  assert.equal(
    deriveCampaignStatus({ ...base, paymentStatus: "unpaid" }, new Date("2026-09-16")),
    "draft"
  );
});

test("serve rotates toward the campaign with fewer impressions", () => {
  const a = {
    placement: "home_plate" as const,
    area: null,
    startsAt: new Date("2026-09-14"),
    endsAt: new Date("2026-09-21"),
    paymentStatus: "paid",
    status: "running",
    impressions: 40,
  };
  const b = { ...a, impressions: 2, startsAt: new Date("2026-09-15") };
  assert.equal(pickServedCampaign([a, b]), b);
});

test("ranges overlap when windows cross", () => {
  const a1 = new Date("2026-09-14");
  const a2 = new Date("2026-09-20");
  const b1 = new Date("2026-09-20");
  const b2 = new Date("2026-09-27");
  assert.equal(rangesOverlap(a1, a2, b1, b2), false);
  assert.equal(rangesOverlap(a1, a2, new Date("2026-09-18"), b2), true);
});
