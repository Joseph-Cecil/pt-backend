import mongoose from "mongoose";
import User from "../models/user";
import ReferralCredit from "../models/referralCredit";
import Settings from "../models/settings";

export const REFERRAL_CREDIT_GHS = 10;
export const REFERRALS_PER_FREE_DELIVERY = 2;
export const DEFAULT_REFERRAL_FIRST_ORDER_DISCOUNT_PCT = 50;

export const clampDiscountPct = (value: unknown): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_REFERRAL_FIRST_ORDER_DISCOUNT_PCT;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
};

export const computeReferralFirstOrderDeliveryFee = (
  deliveryFee: number,
  discountPct: number
): { finalFee: number; discountGhs: number } => {
  const fee = Math.max(0, Number(deliveryFee) || 0);
  const pct = clampDiscountPct(discountPct);
  const discountGhs = Math.round(fee * (pct / 100) * 100) / 100;
  const finalFee = Math.max(0, Math.round((fee - discountGhs) * 100) / 100);
  return { finalFee, discountGhs };
};

export const getReferralFirstOrderDiscountPct = async (): Promise<number> => {
  const settings = await Settings.findOne().sort({ updatedAt: -1 }).select("referralFirstOrderDeliveryDiscountPct").lean<{ referralFirstOrderDeliveryDiscountPct?: number } | null>();
  if (settings && typeof settings.referralFirstOrderDeliveryDiscountPct === "number") {
    return clampDiscountPct(settings.referralFirstOrderDeliveryDiscountPct);
  }
  return DEFAULT_REFERRAL_FIRST_ORDER_DISCOUNT_PCT;
};

/**
 * Every 2 referred friends whose first order is delivered earns the referrer
 * 1 free same-neighbourhood delivery credit. The referred friend gets the
 * configured % off delivery on their first order at checkout.
 */
export const grantReferralOnFirstDelivered = async (userId: unknown): Promise<void> => {
  if (!userId) return;
  const id =
    typeof userId === "object" && userId !== null && "_id" in (userId as object)
      ? (userId as { _id: unknown })._id
      : userId;

  const user = await User.findById(id);
  if (!user) return;
  const referrerId = user.get("referredBy");
  if (!referrerId) return;

  const already = await ReferralCredit.findOne({
    user: referrerId,
    counterpart: user._id,
    kind: "referrer_qualified",
  });
  if (already) return;

  const completed = Number(user.get("completedOrdersCount") || 0);
  // Caller increments completedOrdersCount before this; first delivered ⇒ count === 1
  if (completed !== 1) return;

  await ReferralCredit.create({
    user: referrerId,
    counterpart: user._id,
    kind: "referrer_qualified",
    amountGhs: 0,
  });

  const qualifiedCount = await ReferralCredit.countDocuments({
    user: referrerId,
    kind: "referrer_qualified",
  });

  if (qualifiedCount > 0 && qualifiedCount % REFERRALS_PER_FREE_DELIVERY === 0) {
    await ReferralCredit.create({
      user: referrerId,
      counterpart: user._id,
      kind: "referrer_reward",
      amountGhs: 0,
    });
    await User.findByIdAndUpdate(referrerId, {
      $inc: { freeDeliveryCredits: 1 },
    });
  }
};

export const applyReferralCode = async (
  newUserId: unknown,
  code: string | undefined | null
): Promise<{ ok: boolean; message?: string }> => {
  if (!code || !String(code).trim()) return { ok: true };
  const normalized = String(code).trim().toUpperCase();
  const referrer = await User.findOne({ referralCode: normalized });
  if (!referrer) return { ok: false, message: "That referral code is not recognised" };
  if (String(referrer._id) === String(newUserId)) {
    return { ok: false, message: "You cannot use your own code" };
  }
  const user = await User.findById(newUserId);
  if (!user) return { ok: false, message: "User not found" };
  if (user.get("referredBy")) return { ok: true };
  user.set("referredBy", referrer._id);
  await user.save();
  return { ok: true };
};

export const referralStatsFor = async (userId: string) => {
  const uid = new mongoose.Types.ObjectId(userId);
  const [friends, qualifiedReferrals, freeDeliveriesEarned, refereeFirstOrderDiscountPct] =
    await Promise.all([
      User.countDocuments({ referredBy: userId }),
      ReferralCredit.countDocuments({ user: uid, kind: "referrer_qualified" }),
      ReferralCredit.countDocuments({ user: uid, kind: "referrer_reward" }),
      getReferralFirstOrderDiscountPct(),
    ]);
  return {
    friendsJoined: friends,
    qualifiedReferrals,
    freeDeliveriesEarned,
    towardNextFreeDelivery: qualifiedReferrals % REFERRALS_PER_FREE_DELIVERY,
    referralsNeeded: REFERRALS_PER_FREE_DELIVERY,
    refereeFirstOrderDiscountPct,
    earnedGhs: freeDeliveriesEarned * REFERRAL_CREDIT_GHS,
  };
};
