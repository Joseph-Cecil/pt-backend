import { Request, Response } from "express";
import { logAdminAction } from "../utils/audit";
import mongoose from "mongoose";
import AdCampaign from "../models/adCampaign";
import Restaurant from "../models/restaurant";
import UserSettings from "../models/UserSettings";
import User from "../models/user";
import SystemSetting from "../models/systemSetting";
import { AD_RATE_CARD_GHS, AD_SLOT_WEEKS_AHEAD, AD_SOURCE_COOKIE, type AdPlacement } from "../config/adRates";
import { isFestiveThemeId, resolveBannerImage } from "../config/festiveThemes";
import { findAreaByIdOrSlugOrName } from "../services/geo";
import {
  campaignAreaMatches,
  deriveCampaignStatus,
  eligibleForWhatsAppBlast,
  isAdPlacement,
  isServable,
  normalizeCampaignArea,
  priceForPlacement,
  rankServedCampaigns,
  slotTakenBy,
  upcomingWeeks,
} from "../services/ads";
import { getMondaySundayRange } from "../utils/jobGuards";
import { env } from "../config/env";

const adSameSite = env.COOKIE_SAMESITE || "lax";
const SOURCE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: env.NODE_ENV === "production" || adSameSite === "none",
  sameSite: adSameSite as "strict" | "lax" | "none",
  maxAge: 14 * 24 * 60 * 60 * 1000,
};

const publicCampaign = (campaign: {
  _id: unknown;
  placement: string;
  area?: string | null;
  festiveTheme?: string | null;
  imageUrl?: string | null;
  headline: string;
  startsAt: Date;
  endsAt: Date;
  vendor?: { _id?: unknown; restaurantName?: string; areaName?: string } | unknown;
}) => {
  const vendor = campaign.vendor as
    | { _id?: unknown; restaurantName?: string; areaName?: string }
    | undefined;
  const vendorId =
    vendor && typeof vendor === "object" && vendor._id
      ? String(vendor._id)
      : campaign.vendor
        ? String(campaign.vendor)
        : null;
  return {
    id: String(campaign._id),
    placement: campaign.placement,
    area: campaign.area ?? null,
    ...resolveBannerImage(campaign),
    headline: campaign.headline,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
    vendorId,
    restaurantName: vendor?.restaurantName || null,
    vendorAreaName: vendor?.areaName || null,
  };
};

const persistDerivedStatus = async (campaign: any) => {
  const next = deriveCampaignStatus({
    paymentStatus: campaign.get("paymentStatus"),
    status: campaign.get("status"),
    startsAt: campaign.get("startsAt"),
    endsAt: campaign.get("endsAt"),
  });
  if (campaign.get("status") !== next) {
    campaign.set("status", next);
    await campaign.save();
  }
  return next;
};

const vendorRestaurant = async (userId: string) =>
  Restaurant.findOne({ user: userId });

const loadMine = async (req: Request, res: Response) => {
  const restaurant = await vendorRestaurant(req.userId);
  if (!restaurant) {
    res.status(404).json({ message: "Open a shop before you book an advert" });
    return null;
  }
  return restaurant;
};

export const getSlots = async (req: Request, res: Response) => {
  try {
    const placementRaw = String(req.query.placement || "");
    if (!isAdPlacement(placementRaw)) {
      return res.status(400).json({
        message: "placement must be home_plate, shop_list, or whatsapp_blast",
      });
    }
    const placement: AdPlacement = placementRaw;
    const areaNorm = normalizeCampaignArea(placement, String(req.query.area || ""));
    if (!areaNorm.ok) return res.status(400).json({ message: areaNorm.message });
    let areaName = areaNorm.area;
    if (areaName) {
      const area = await findAreaByIdOrSlugOrName(areaName);
      if (area) areaName = area.name;
    }

    const weeks = upcomingWeeks(AD_SLOT_WEEKS_AHEAD);
    const spanStart = weeks[0].weekStart;
    const spanEnd = weeks[weeks.length - 1].weekEnd;
    const booked = await AdCampaign.find({
      placement,
      paymentStatus: "paid",
      startsAt: { $lt: spanEnd },
      endsAt: { $gt: spanStart },
    }).lean();

    const campaigns = booked.map((c) => ({
      placement: c.placement,
      area: c.area ?? null,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      paymentStatus: c.paymentStatus,
      status: c.status,
    }));

    return res.json({
      placement,
      area: areaName,
      rateGhs: priceForPlacement(placement),
      weeks: weeks.map((w) => {
        const taken = slotTakenBy(
          w.weekStart,
          w.weekEnd,
          placement,
          areaName,
          campaigns
        );
        return {
          weekStart: w.weekStart,
          weekEnd: w.weekEnd,
          available: !taken,
        };
      }),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not load advert slots" });
  }
};

export const serveAd = async (req: Request, res: Response) => {
  try {
    const placementRaw = String(req.query.placement || "home_plate");
    if (!isAdPlacement(placementRaw)) {
      return res.status(400).json({ message: "Unknown placement" });
    }
    const placement: AdPlacement = placementRaw;
    let queryArea = typeof req.query.area === "string" ? req.query.area : "";
    if (queryArea) {
      const area = await findAreaByIdOrSlugOrName(queryArea);
      if (area) queryArea = area.name;
    }

    let whatsappVendorOffers = false;
    if (placement === "whatsapp_blast" && req.userId) {
      const settings = (await UserSettings.findOne({ user: req.userId }).lean()) as
        | { channels?: { whatsappVendorOffers?: boolean } }
        | null;
      whatsappVendorOffers = eligibleForWhatsAppBlast(settings?.channels);
    }

    const now = new Date();
    const candidates = await AdCampaign.find({
      placement,
      paymentStatus: "paid",
      startsAt: { $lte: now },
      endsAt: { $gte: now },
      status: { $in: ["scheduled", "running"] },
    })
      .populate("vendor", "restaurantName areaName")
      .lean();

    const eligible = candidates.filter((c) => {
      const servable = isServable(
        {
          placement: c.placement,
          area: c.area ?? null,
          startsAt: c.startsAt,
          endsAt: c.endsAt,
          paymentStatus: c.paymentStatus,
          status: c.status,
          impressions: c.impressions,
        },
        { placement, area: queryArea, now, whatsappVendorOffers }
      );
      if (!servable) return false;
      // Home plate is Accra-wide stock, but the hero only shows adverts from
      // shops in the selected delivery area (see campaignAreaMatches).
      if (placement !== "home_plate") return true;
      const vendor = c.vendor as { areaName?: string } | undefined;
      return campaignAreaMatches(c.area ?? null, vendor?.areaName, queryArea);
    });

    const servedCampaigns = rankServedCampaigns(
      eligible as Array<{
        placement: string;
        area: string | null;
        startsAt: Date;
        endsAt: Date;
        paymentStatus: string;
        status: string;
        impressions?: number;
        _id: unknown;
        festiveTheme?: string | null;
        imageUrl?: string | null;
        headline: string;
        vendor?: unknown;
      }>
    ).slice(0, 3);
    const served = servedCampaigns[0] ?? null;
    if (!served) {
      return res.json({ campaign: null, campaigns: [] });
    }

    res.cookie(AD_SOURCE_COOKIE, String(served._id), SOURCE_COOKIE_OPTIONS);
    return res.json({
      campaign: publicCampaign(served),
      campaigns: servedCampaigns.map((c) => publicCampaign(c)),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not serve an advert" });
  }
};

export const listMyAds = async (req: Request, res: Response) => {
  try {
    const restaurant = await loadMine(req, res);
    if (!restaurant) return;
    const campaigns = await AdCampaign.find({ vendor: restaurant._id }).sort({
      createdAt: -1,
    });
    for (const c of campaigns) await persistDerivedStatus(c);
    return res.json({ campaigns });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not load your adverts" });
  }
};

export const bookAd = async (req: Request, res: Response) => {
  try {
    const restaurant = await loadMine(req, res);
    if (!restaurant) return;
    if (!restaurant.verified) {
      return res.status(403).json({ message: "Shop must be verified before you can advertise" });
    }

    const placementRaw = req.body.placement;
    if (!isAdPlacement(placementRaw)) {
      return res.status(400).json({ message: "Unknown placement" });
    }
    const placement: AdPlacement = placementRaw;
    const areaNorm = normalizeCampaignArea(placement, req.body.area);
    if (!areaNorm.ok) return res.status(400).json({ message: areaNorm.message });
    let areaName = areaNorm.area;
    if (areaName) {
      const area = await findAreaByIdOrSlugOrName(areaName);
      if (!area) return res.status(400).json({ message: "Unknown neighbourhood" });
      areaName = area.name;
    }

    const headline = String(req.body.headline || "").trim();
    const imageUrl = String(req.body.imageUrl || "").trim();
    if (!headline) return res.status(400).json({ message: "Headline is required" });
    // A festive theme supplies the artwork only. It never affects the dates below.
    const themeRaw = req.body.festiveTheme || null;
    if (themeRaw !== null && !isFestiveThemeId(themeRaw)) {
      return res.status(400).json({ message: "Unknown festive banner" });
    }
    const festiveTheme = themeRaw;
    if (!imageUrl && !festiveTheme) return res.status(400).json({ message: "Image is required" });

    const weekFrom = req.body.weekStart || req.body.startsAt;
    if (!weekFrom) {
      return res.status(400).json({ message: "Pick a week to run the advert" });
    }
    const { start: startsAt, end: endsAt } = getMondaySundayRange(new Date(weekFrom));
    if (Number.isNaN(startsAt.getTime())) {
      return res.status(400).json({ message: "Invalid week" });
    }

    const overlap = await AdCampaign.find({
      placement,
      paymentStatus: "paid",
      startsAt: { $lt: endsAt },
      endsAt: { $gt: startsAt },
    }).lean();
    const taken = slotTakenBy(
      startsAt,
      endsAt,
      placement,
      areaName,
      overlap.map((c) => ({
        placement: c.placement,
        area: c.area ?? null,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        paymentStatus: c.paymentStatus,
        status: c.status,
      }))
    );
    if (taken) {
      return res.status(409).json({ message: "That week is already booked" });
    }

    const priceGhs = priceForPlacement(placement);
    const campaign = await AdCampaign.create({
      vendor: restaurant._id,
      placement,
      area: areaName,
      festiveTheme,
      imageUrl: imageUrl || undefined,
      headline,
      startsAt,
      endsAt,
      priceGhs,
      paymentStatus: "unpaid",
      status: "draft",
    });

    return res.status(201).json({
      campaign,
      payment: {
        amountGhs: priceGhs,
        instructions:
          "Pay this amount by MoMo, then POST the transaction reference to /api/ads/:id/pay.",
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not book the advert" });
  }
};

const markPaid = async (
  campaign: mongoose.Document,
  paymentRef: string,
  confirmedBy?: string
) => {
  campaign.set("paymentStatus", "paid");
  campaign.set("paymentRef", paymentRef);
  campaign.set("paymentConfirmedAt", new Date());
  if (confirmedBy) campaign.set("paymentConfirmedBy", confirmedBy);
  const next = deriveCampaignStatus({
    paymentStatus: "paid",
    status: campaign.get("status") === "paused" ? "paused" : "scheduled",
    startsAt: campaign.get("startsAt"),
    endsAt: campaign.get("endsAt"),
  });
  campaign.set("status", next);
  await campaign.save();
  return campaign;
};

export const payAd = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid advert" });
    }
    const paymentRef = String(req.body.paymentRef || "").trim();
    if (paymentRef.length < 4) {
      return res.status(400).json({ message: "MoMo transaction reference is required" });
    }

    const campaign = await AdCampaign.findById(id);
    if (!campaign) return res.status(404).json({ message: "Advert not found" });

    const role = (req as Request & { role?: string }).role;
    const isAdmin = role === "superadmin";
    if (!isAdmin) {
      const restaurant = await loadMine(req, res);
      if (!restaurant) return;
      if (String(campaign.vendor) !== String(restaurant._id)) {
        return res.sendStatus(403);
      }
    }

    if (campaign.paymentStatus === "paid") {
      return res.json({ campaign, alreadyPaid: true });
    }
    if (campaign.paymentStatus === "refunded") {
      return res.status(409).json({ message: "This advert was refunded" });
    }

    // Superadmin may confirm immediately. Vendors only claim a MoMo ref —
    // admin must confirm before the campaign can serve.
    if (isAdmin) {
      await markPaid(campaign, paymentRef, req.userId);
      void logAdminAction({
        actor: req.userId,
        action: "AD_PAYMENT_CONFIRMED",
        targetModel: "AdCampaign",
        targetId: id,
        metadata: { paymentRef },
        ip: req.ip,
      });
      return res.json({ campaign, confirmed: true });
    }

    campaign.set("paymentRef", paymentRef);
    campaign.set("paymentStatus", "pending_confirm");
    campaign.set("paymentClaimedAt", new Date());
    await campaign.save();
    return res.json({
      campaign,
      awaitingConfirmation: true,
      message: "MoMo ref recorded. An admin will confirm payment before the advert goes live.",
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not record payment" });
  }
};

const bumpCounter = async (req: Request, res: Response, field: "impressions" | "clicks") => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid advert" });
    }
    const campaign = await AdCampaign.findOneAndUpdate(
      { _id: id, paymentStatus: "paid", status: { $in: ["running", "scheduled"] } },
      { $inc: { [field]: 1 } },
      { new: true }
    ).select("_id impressions clicks");
    if (!campaign) return res.status(404).json({ message: "Advert not found" });
    return res.json({
      id: String(campaign._id),
      impressions: campaign.impressions,
      clicks: campaign.clicks,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not record that event" });
  }
};

export const recordImpression = (req: Request, res: Response) =>
  bumpCounter(req, res, "impressions");
export const recordClick = (req: Request, res: Response) => bumpCounter(req, res, "clicks");

export const listAdminAds = async (_req: Request, res: Response) => {
  try {
    const campaigns = await AdCampaign.find()
      .populate("vendor", "restaurantName areaName")
      .sort({ createdAt: -1 })
      .limit(200);
    for (const c of campaigns) await persistDerivedStatus(c);
    const settings = await SystemSetting.findOne();
    return res.json({
      campaigns,
      homeBannerEnabled: settings?.isBannerEnabled ?? false,
      rateCardGhs: AD_RATE_CARD_GHS,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not load adverts" });
  }
};

export const patchAdminAd = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (id === "home-banner") {
      const enabled = req.body.homeBannerEnabled;
      if (typeof enabled !== "boolean") {
        return res.status(400).json({ message: "homeBannerEnabled must be true or false" });
      }
      const setting = await SystemSetting.findOneAndUpdate(
        {},
        { isBannerEnabled: enabled },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      return res.json({ homeBannerEnabled: setting.isBannerEnabled });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid advert" });
    }
    const campaign = await AdCampaign.findById(id);
    if (!campaign) return res.status(404).json({ message: "Advert not found" });

    if (typeof req.body.headline === "string") campaign.headline = req.body.headline.trim();
    if (typeof req.body.imageUrl === "string") {
      campaign.imageUrl = req.body.imageUrl.trim();
      // An image set by an admin replaces the artwork, so it must not stay hidden behind a theme.
      if (campaign.imageUrl) campaign.set("festiveTheme", null);
    }
    if (typeof req.body.endsAt === "string") {
      const endsAt = new Date(req.body.endsAt);
      if (!Number.isNaN(endsAt.getTime())) campaign.endsAt = endsAt;
    }
    if (req.body.status === "paused") campaign.set("status", "paused");
    if (req.body.status === "running" && campaign.paymentStatus === "paid") {
      campaign.set("status", "running");
    }
    if (req.body.status === "ended") campaign.set("status", "ended");
    if (req.body.paymentStatus === "refunded") {
      campaign.set("paymentStatus", "refunded");
      campaign.set("status", "ended");
    }
    if (req.body.paymentStatus === "paid") {
      const ref =
        String(req.body.paymentRef || campaign.paymentRef || "").trim() || "admin-confirmed";
      await markPaid(campaign, ref, req.userId);
      void logAdminAction({
        actor: req.userId,
        action: "AD_PAYMENT_CONFIRMED",
        targetModel: "AdCampaign",
        targetId: id,
        metadata: { paymentRef: ref, via: "admin_patch" },
        ip: req.ip,
      });
    }

    await persistDerivedStatus(campaign);

    if (typeof req.body.homeBannerEnabled === "boolean") {
      await SystemSetting.findOneAndUpdate(
        {},
        { isBannerEnabled: req.body.homeBannerEnabled },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    if (req.body.status === "paused" || req.body.paymentStatus === "refunded" || typeof req.body.homeBannerEnabled === "boolean") {
      void logAdminAction({
        actor: req.userId,
        action: "AD_ADMIN_PATCH",
        targetModel: "AdCampaign",
        targetId: id === "home-banner" ? undefined : id,
        metadata: {
          status: req.body.status,
          paymentStatus: req.body.paymentStatus,
          homeBannerEnabled: req.body.homeBannerEnabled,
        },
        ip: req.ip,
      });
    }

    const settings = await SystemSetting.findOne();
    return res.json({
      campaign,
      homeBannerEnabled: settings?.isBannerEnabled ?? false,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not update advert" });
  }
};

export const blastAudience = async (req: Request, res: Response) => {
  try {
    const optedIn = await UserSettings.find({
      "channels.whatsappVendorOffers": true,
    }).select("user");
    const userIds = optedIn.map((s) => s.user);
    const withWhatsApp = await User.countDocuments({
      _id: { $in: userIds },
      whatsappNumber: { $exists: true, $nin: [null, ""] },
    });
    return res.json({
      optedInCount: withWhatsApp,
      campaignId: req.params.id,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not count blast audience" });
  }
};

export const dispatchBlast = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid advert" });
    }
    const campaign = await AdCampaign.findById(id);
    if (!campaign) return res.status(404).json({ message: "Advert not found" });
    if (campaign.placement !== "whatsapp_blast") {
      return res.status(400).json({ message: "This advert is not a WhatsApp blast" });
    }
    await persistDerivedStatus(campaign);
    if (campaign.paymentStatus !== "paid" || campaign.status !== "running") {
      return res.status(409).json({ message: "Blast only runs while the paid week is live" });
    }

    const optedIn = await UserSettings.find({
      "channels.whatsappVendorOffers": true,
    }).select("user");
    const users = await User.find({
      _id: { $in: optedIn.map((s) => s.user) },
      whatsappNumber: { $exists: true, $nin: [null, ""] },
    }).select("whatsappNumber");

    campaign.set("blastQueuedAt", new Date());
    campaign.set("blastAudienceCount", users.length);
    await campaign.save();

    const { notifyAdLiveWhatsApp } = await import("../services/whatsappOrderHooks");
    const queued = await notifyAdLiveWhatsApp(
      campaign,
      users.map((u) => String(u.whatsappNumber))
    );

    return res.json({
      queued,
      sent: 0,
      message:
        queued > 0
          ? "Blast queued for opted-in numbers. Meta send runs when WHATSAPP_TEMPLATES_LIVE=true."
          : "No opted-in WhatsApp numbers to queue.",
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not queue the blast" });
  }
};

export const resolveAttributedCampaign = async (
  campaignId: string | undefined,
  restaurantId: mongoose.Types.ObjectId
): Promise<mongoose.Types.ObjectId | null> => {
  if (!campaignId || !mongoose.Types.ObjectId.isValid(campaignId)) return null;
  const campaign = await AdCampaign.findById(campaignId).select("vendor paymentStatus");
  if (!campaign) return null;
  if (campaign.paymentStatus !== "paid") return null;
  if (String(campaign.vendor) !== String(restaurantId)) return null;
  return campaign._id as mongoose.Types.ObjectId;
};

export const bumpAttributedOrder = async (campaignId: mongoose.Types.ObjectId) => {
  await AdCampaign.updateOne({ _id: campaignId }, { $inc: { attributedOrders: 1 } });
};
