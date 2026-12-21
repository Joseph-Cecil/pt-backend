import mongoose from "mongoose";

/**
 * Weekly shelf fee a shop owes Ago. One row per shop per Mon–Sun week.
 * Finance books only paid rows as collected revenue.
 */
const shopFeeChargeSchema = new mongoose.Schema(
  {
    restaurant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
      index: true,
    },
    weekStart: { type: Date, required: true, index: true },
    weekEnd: { type: Date, required: true },
    amountGhs: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "GHS" },
    isPaid: { type: Boolean, default: false, index: true },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

shopFeeChargeSchema.index({ restaurant: 1, weekStart: 1 }, { unique: true });

const ShopFeeCharge =
  mongoose.models.ShopFeeCharge || mongoose.model("ShopFeeCharge", shopFeeChargeSchema);

export default ShopFeeCharge;
