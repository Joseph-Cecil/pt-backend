import mongoose from "mongoose";
import { AD_PLACEMENTS } from "../config/adRates";
import { FESTIVE_THEME_IDS } from "../config/festiveThemes";

const adCampaignSchema = new mongoose.Schema(
  {
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
      index: true,
    },
    placement: {
      type: String,
      enum: AD_PLACEMENTS,
      required: true,
      index: true,
    },
    area: { type: String, default: null, index: true },
    /** Built-in artwork. When set, imageUrl is only a stored fallback. */
    festiveTheme: { type: String, enum: [...FESTIVE_THEME_IDS, null], default: null },
    imageUrl: {
      type: String,
      required: function (this: { festiveTheme?: string | null }) {
        return !this.festiveTheme;
      },
      trim: true,
    },
    headline: { type: String, required: true, trim: true, maxlength: 120 },
    startsAt: { type: Date, required: true, index: true },
    endsAt: { type: Date, required: true, index: true },
    priceGhs: { type: Number, required: true, min: 0 },
    paymentStatus: {
      type: String,
      enum: ["unpaid", "pending_confirm", "paid", "refunded"],
      default: "unpaid",
      index: true,
    },
    paymentRef: { type: String, default: "", trim: true },
    paymentClaimedAt: { type: Date, default: null },
    paymentConfirmedAt: { type: Date, default: null },
    paymentConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    status: {
      type: String,
      enum: ["draft", "scheduled", "running", "ended", "paused"],
      default: "draft",
      index: true,
    },
    impressions: { type: Number, default: 0, min: 0 },
    clicks: { type: Number, default: 0, min: 0 },
    attributedOrders: { type: Number, default: 0, min: 0 },
    blastQueuedAt: { type: Date, default: null },
    blastAudienceCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

adCampaignSchema.index({ placement: 1, paymentStatus: 1, status: 1, startsAt: 1, endsAt: 1 });

const AdCampaign =
  mongoose.models.AdCampaign || mongoose.model("AdCampaign", adCampaignSchema);

export default AdCampaign;
