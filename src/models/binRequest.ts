import mongoose from "mongoose";
import { settledAtPlugin } from "./plugins/settledAt";

export const BIN_STATUSES = [
  "pending",
  "assigned",
  "enroute",
  "collected",
  "cancelled",
] as const;

export type BinStatus = (typeof BIN_STATUSES)[number];

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: BIN_STATUSES, required: true },
    changedAt: { type: Date, default: Date.now },
    note: { type: String },
  },
  { _id: false }
);

const binRequestSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    phoneNumber: { type: String, required: true, trim: true },
    customerName: { type: String, default: "" },
    areaName: { type: String, required: true, trim: true, index: true },
    landmark: { type: String, required: true, trim: true },
    gatePhotoUrl: { type: String, default: null },
    loadType: {
      type: String,
      enum: ["bags", "full_skip"],
      required: true,
    },
    bagCount: { type: Number, min: 1, max: 20, default: 1 },
    preferredWindow: {
      type: String,
      enum: ["morning", "afternoon", "evening", "missed_us"],
      default: "morning",
    },
    /** Municipal truck skipped them — urgent catch-up. */
    missedUs: { type: Boolean, default: false },
    notes: { type: String, default: "" },
    // What the customer pays (after any promo). Collector split uses feeGhs + promoDiscountGhs.
    feeGhs: { type: Number, required: true, min: 0 },
    promoCode: { type: String, default: null },
    promoDiscountGhs: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: BIN_STATUSES,
      default: "pending",
      index: true,
    },
    statusHistory: { type: [statusHistorySchema], default: [] },
    trackingId: { type: String, unique: true, sparse: true, index: true },
    /** Trained delivery user — never a random food rider. */
    collectorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    /** External partner row when no app collector. */
    collectorPartner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BinCollectorPartner",
      default: null,
    },
    collectorNotifiedAt: { type: Date, default: null },
    channel: {
      type: String,
      enum: ["app", "whatsapp", "handler"],
      default: "app",
    },
  },
  { timestamps: true }
);

binRequestSchema.index({ status: 1, createdAt: -1 });
binRequestSchema.index({ areaName: 1, status: 1 });

binRequestSchema.plugin(settledAtPlugin, { statuses: ["collected"] });

const BinRequest =
  mongoose.models.BinRequest || mongoose.model("BinRequest", binRequestSchema);

export default BinRequest;
