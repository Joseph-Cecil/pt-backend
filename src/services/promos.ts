import Promo, { PROMO_SERVICES, type PromoService } from "../models/promo";

export class PromoError extends Error {
  status = 400;
}

export type AppliedPromo = {
  promoId: string;
  code: string;
  name: string;
  discountPct: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export const normalizePromoCode = (raw: unknown): string =>
  typeof raw === "string" ? raw.trim().toUpperCase() : "";

export const isPromoService = (s: unknown): s is PromoService =>
  typeof s === "string" && (PROMO_SERVICES as readonly string[]).includes(s);

/** Pure: discount on a fee, never below zero. */
export const computePromoDiscount = (
  feeGhs: number,
  discountPct: number
): { finalFee: number; discountGhs: number } => {
  const fee = Math.max(0, Number(feeGhs) || 0);
  const pct = Math.max(0, Math.min(100, Number(discountPct) || 0));
  const discountGhs = round2(fee * (pct / 100));
  return { finalFee: round2(Math.max(0, fee - discountGhs)), discountGhs };
};

const liveFilter = (now: Date) => ({
  isActive: true,
  $and: [
    { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
    { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
  ],
});

/**
 * Look up a live promo for a service without consuming a use.
 * Throws PromoError with a customer-readable message when it can't be used.
 */
export const findUsablePromo = async (
  rawCode: unknown,
  service: PromoService
): Promise<AppliedPromo> => {
  const code = normalizePromoCode(rawCode);
  if (!code) throw new PromoError("Enter a promo code");
  const promo = await Promo.findOne({ code, ...liveFilter(new Date()) }).lean<any>();
  if (!promo) throw new PromoError("That promo code is not valid or has expired");
  if (!(promo.appliesTo || []).includes(service)) {
    throw new PromoError("That promo code doesn't apply to this service");
  }
  if (promo.maxUses != null && promo.usesCount >= promo.maxUses) {
    throw new PromoError("That promo code has been fully used");
  }
  return {
    promoId: String(promo._id),
    code: promo.code,
    name: promo.name,
    discountPct: promo.discountPct,
  };
};

/**
 * Atomically reserve one use. Returns false if the promo ran out or was
 * switched off between validation and checkout.
 */
export const consumePromoUse = async (promoId: string): Promise<boolean> => {
  const updated = await Promo.findOneAndUpdate(
    {
      _id: promoId,
      ...liveFilter(new Date()),
      $or: [{ maxUses: null }, { $expr: { $lt: ["$usesCount", "$maxUses"] } }],
    },
    { $inc: { usesCount: 1 } },
    { new: true }
  );
  return Boolean(updated);
};

/**
 * Validate + reserve in one step for order creation. Returns null when no
 * code was supplied. Throws PromoError when a supplied code can't be used,
 * so the customer never pays a fee they were shown as discounted.
 */
export const claimPromoForOrder = async (
  rawCode: unknown,
  service: PromoService
): Promise<AppliedPromo | null> => {
  if (!normalizePromoCode(rawCode)) return null;
  const promo = await findUsablePromo(rawCode, service);
  if (!(await consumePromoUse(promo.promoId))) {
    throw new PromoError("That promo code has just run out");
  }
  return promo;
};

/** The promo currently featured on the homepage popup, if any. */
export const findBannerPromo = async () =>
  Promo.findOne({ showBanner: true, ...liveFilter(new Date()) })
    .sort({ updatedAt: -1 })
    .select(
      "name code discountPct appliesTo endsAt bannerMode bannerImageUrl bannerHeadline bannerMessage updatedAt"
    )
    .lean();
