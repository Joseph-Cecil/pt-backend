import { getMondaySundayRange } from "../utils/jobGuards";
import {
  AD_PLACEMENTS,
  AD_RATE_CARD_GHS,
  AD_SLOT_WEEKS_AHEAD,
  type AdPlacement,
} from "../config/adRates";

export type AdPaymentStatus = "unpaid" | "paid" | "refunded";
export type AdStatus = "draft" | "scheduled" | "running" | "ended" | "paused";

export type CampaignLike = {
  placement: AdPlacement | string;
  area?: string | null;
  startsAt: Date;
  endsAt: Date;
  priceGhs?: number;
  paymentStatus: AdPaymentStatus | string;
  status: AdStatus | string;
  impressions?: number;
};

export const isAdPlacement = (value: unknown): value is AdPlacement =>
  typeof value === "string" && (AD_PLACEMENTS as readonly string[]).includes(value);

export const priceForPlacement = (placement: AdPlacement): number =>
  AD_RATE_CARD_GHS[placement];

/** home_plate is Accra-wide. shop_list must name a neighbourhood. */
export const normalizeCampaignArea = (
  placement: AdPlacement,
  area: string | null | undefined
): { ok: true; area: string | null } | { ok: false; message: string } => {
  const trimmed = typeof area === "string" ? area.trim() : "";
  if (placement === "home_plate") {
    return { ok: true, area: null };
  }
  if (placement === "shop_list" && !trimmed) {
    return { ok: false, message: "Area boost needs a neighbourhood" };
  }
  return { ok: true, area: trimmed || null };
};

export const rangesOverlap = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean =>
  aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();

export const upcomingWeeks = (count = AD_SLOT_WEEKS_AHEAD, from = new Date()) => {
  const first = getMondaySundayRange(from);
  const weeks: Array<{ weekStart: Date; weekEnd: Date }> = [];
  for (let i = 0; i < count; i++) {
    const start = new Date(first.start);
    start.setDate(start.getDate() + i * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    weeks.push({ weekStart: start, weekEnd: end });
  }
  return weeks;
};

export const occupiesSlot = (campaign: CampaignLike): boolean =>
  campaign.paymentStatus === "paid";

export const slotTakenBy = (
  weekStart: Date,
  weekEnd: Date,
  placement: AdPlacement,
  area: string | null,
  campaigns: CampaignLike[]
): CampaignLike | null => {
  const areaKey = (area || "").trim().toLowerCase();
  for (const campaign of campaigns) {
    if (!occupiesSlot(campaign)) continue;
    if (campaign.placement !== placement) continue;
    const campaignArea = (campaign.area || "").trim().toLowerCase();
    if (campaignArea !== areaKey) continue;
    if (rangesOverlap(campaign.startsAt, campaign.endsAt, weekStart, weekEnd)) {
      return campaign;
    }
  }
  return null;
};

export const deriveCampaignStatus = (
  campaign: Pick<CampaignLike, "paymentStatus" | "status" | "startsAt" | "endsAt">,
  now = new Date()
): AdStatus => {
  if (campaign.status === "paused") return "paused";
  if (campaign.paymentStatus === "refunded") return "ended";
  if (campaign.paymentStatus !== "paid") return "draft";
  if (now.getTime() > campaign.endsAt.getTime()) return "ended";
  if (now.getTime() < campaign.startsAt.getTime()) return "scheduled";
  return "running";
};

export const areaMatchesServe = (
  campaignArea: string | null | undefined,
  queryArea: string | null | undefined
): boolean => {
  const stored = (campaignArea || "").trim().toLowerCase();
  if (!stored) return true;
  const query = (queryArea || "").trim().toLowerCase();
  if (!query) return false;
  return stored === query;
};

export const isServable = (
  campaign: CampaignLike,
  opts: {
    placement: AdPlacement;
    area?: string | null;
    now?: Date;
    whatsappVendorOffers?: boolean;
  }
): boolean => {
  if (campaign.placement !== opts.placement) return false;
  if (campaign.paymentStatus !== "paid") return false;
  const status = deriveCampaignStatus(campaign, opts.now);
  if (status !== "running") return false;
  if (!areaMatchesServe(campaign.area, opts.area)) return false;
  if (opts.placement === "whatsapp_blast" && opts.whatsappVendorOffers !== true) {
    return false;
  }
  return true;
};

/** Blasts only go to people who opted into vendor offers. Default is off. */
export const eligibleForWhatsAppBlast = (channels: {
  whatsappVendorOffers?: boolean;
} | null | undefined): boolean => channels?.whatsappVendorOffers === true;

export const pickServedCampaign = <T extends CampaignLike>(campaigns: T[]): T | null => {
  if (campaigns.length === 0) return null;
  return [...campaigns].sort((a, b) => {
  const ai = a.impressions ?? 0;
  const bi = b.impressions ?? 0;
  if (ai !== bi) return ai - bi;
  return a.startsAt.getTime() - b.startsAt.getTime();
  })[0];
};

/** Rotation order for serving several adverts at once (fewest impressions first). */
export const rankServedCampaigns = <T extends CampaignLike>(campaigns: T[]): T[] =>
  [...campaigns].sort((a, b) => {
    const ai = a.impressions ?? 0;
    const bi = b.impressions ?? 0;
    if (ai !== bi) return ai - bi;
    return a.startsAt.getTime() - b.startsAt.getTime();
  });

/**
 * Home-plate adverts are Accra-wide (no campaign area), so the homepage hero
 * additionally requires the advertiser's shop to be in the selected delivery
 * area when one is picked. Campaigns that do name the area match directly.
 * Legacy rows with neither area keep the old Accra-wide behaviour.
 */
export const campaignAreaMatches = (
  campaignArea: string | null | undefined,
  vendorAreaName: string | null | undefined,
  queryArea: string | null | undefined
): boolean => {
  const query = (queryArea || "").trim().toLowerCase();
  if (!query) return true;
  const campaign = (campaignArea || "").trim().toLowerCase();
  if (campaign && campaign === query) return true;
  const vendor = (vendorAreaName || "").trim().toLowerCase();
  if (vendor && vendor === query) return true;
  if (!campaign && !vendor) return true;
  return false;
};
