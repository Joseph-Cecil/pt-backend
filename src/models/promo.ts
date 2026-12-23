import mongoose from "mongoose";

export const PROMO_SERVICES = ["shop", "gas", "wellness", "static", "bin"] as const;
export type PromoService = (typeof PROMO_SERVICES)[number];

export const PROMO_BANNER_MODES = ["template", "image"] as const;

/**
 * Percentage off delivery / booking fees only — never item prices.
 * AgoDeliver absorbs the discount: riders and collectors are paid on the
 * pre-promo fee (see promoDiscountGhs on each order model).
 */
const promoSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9_-]{3,24}$/,
    },
    discountPct: { type: Number, required: true, min: 1, max: 100 },
    appliesTo: {
      type: [{ type: String, enum: PROMO_SERVICES }],
      default: () => [...PROMO_SERVICES],
    },
    isActive: { type: Boolean, default: true },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    /** Null = unlimited. */
    maxUses: { type: Number, default: null, min: 1 },
    usesCount: { type: Number, default: 0, min: 0 },

    showBanner: { type: Boolean, default: false },
    bannerMode: { type: String, enum: PROMO_BANNER_MODES, default: "template" },
    bannerImageUrl: { type: String, default: null },
    bannerImagePublicId: { type: String, default: null },
    bannerHeadline: { type: String, default: "", maxlength: 80 },
    bannerMessage: { type: String, default: "", maxlength: 240 },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

promoSchema.index({ isActive: 1, showBanner: 1, updatedAt: -1 });

export default mongoose.model("Promo", promoSchema);
