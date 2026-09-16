import mongoose from "mongoose";

/**
 * Weekly vendor (shop) payout ledger.
 * Amount due = item subtotals (no platform skim). Delivery/tips excluded.
 */
const shopPayoutSchema = new mongoose.Schema({
  restaurant: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Restaurant",
    required: true,
    index: true,
  },
  weekStart: { type: Date, required: true, index: true },
  weekEnd: { type: Date, required: true },
  currency: { type: String, default: "GHS" },
  /** Gross item sales (sum of order.totalAmount for paid/delivered). */
  grossSalesGhs: { type: Number, required: true, default: 0 },
  commissionPct: { type: Number, required: true, default: 0 },
  commissionGhs: { type: Number, required: true, default: 0 },
  /** What we owe the shop after commission. */
  amountDue: { type: Number, required: true, default: 0 },
  ordersCount: { type: Number, default: 0 },
  lines: [
    {
      orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
      trackingHint: { type: String },
      itemsGhs: { type: Number },
      commissionGhs: { type: Number },
      netGhs: { type: Number },
      deliveredAt: { type: Date },
    },
  ],
  momoPayout: {
    network: { type: String, default: "" },
    number: { type: String, default: "" },
    accountName: { type: String, default: "" },
  },
  momoRef: { type: String, default: "" },
  isPaid: { type: Boolean, default: false, index: true },
  paidAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

shopPayoutSchema.pre("save", function (next) {
  (this as any).updatedAt = new Date();
  next();
});

shopPayoutSchema.index({ restaurant: 1, weekStart: 1 }, { unique: true });

const ShopPayout = mongoose.model("ShopPayout", shopPayoutSchema);
export default ShopPayout;
