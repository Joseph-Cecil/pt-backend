import mongoose from "mongoose";
import User from "../models/user";
import ReferralCredit from "../models/referralCredit";

export const REFERRAL_CREDIT_GHS = 10;

/** ₵10 to referee + ₵10 to referrer on the referee's first delivered shop order. */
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
    user: user._id,
    kind: "referee_reward",
  });
  if (already) return;

  const completed = Number(user.get("completedOrdersCount") || 0);
  // Caller increments completedOrdersCount before this; first delivered ⇒ count === 1
  if (completed !== 1) return;

  await ReferralCredit.create({
    user: user._id,
    counterpart: referrerId,
    kind: "referee_reward",
    amountGhs: REFERRAL_CREDIT_GHS,
  });
  await ReferralCredit.create({
    user: referrerId,
    counterpart: user._id,
    kind: "referrer_reward",
    amountGhs: REFERRAL_CREDIT_GHS,
  });

  user.set("freeDeliveryCredits", (user.get("freeDeliveryCredits") || 0) + 1);
  await user.save();

  await User.findByIdAndUpdate(referrerId, {
    $inc: { freeDeliveryCredits: 1 },
  });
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
  const friends = await User.countDocuments({ referredBy: userId });
  const earned = await ReferralCredit.aggregate([
    {
      $match: {
        user: new mongoose.Types.ObjectId(userId),
        kind: "referrer_reward",
      },
    },
    { $group: { _id: null, total: { $sum: "$amountGhs" } } },
  ]);
  return {
    friendsJoined: friends,
    earnedGhs: earned[0]?.total || 0,
  };
};
