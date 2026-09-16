import mongoose from "mongoose";

const payoutSchema = new mongoose.Schema({
  deliveryPersonnel: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  weekStart: { type: Date, required: true, index: true },
  weekEnd: { type: Date, required: true },
  amountDue: { type: Number, required: true, default: 0 },
  currency: { type: String, default: "GHS" },
  isPaid: { type: Boolean, default: false, index: true },
  paidAt: { type: Date },
  breakdown: {
    ordersCount: { type: Number, default: 0 },
    deliveryFeeShare: { type: Number, default: 0 },
    serviceFeeShare: { type: Number, default: 0 },
    mmFeeShare: { type: Number, default: 0 },
    staticFeeShare: { type: Number, default: 0 },
    gasFeeShare: { type: Number, default: 0 },
    wellnessFeeShare: { type: Number, default: 0 },
    shopOrders: {
      count: { type: Number, default: 0 },
      earnings: { type: Number, default: 0 },
    },
    mobileMoneyTransactions: {
      count: { type: Number, default: 0 },
      earnings: { type: Number, default: 0 },
    },
    staticOrders: {
      count: { type: Number, default: 0 },
      earnings: { type: Number, default: 0 },
    },
    gasOrders: {
      count: { type: Number, default: 0 },
      earnings: { type: Number, default: 0 },
    },
    wellnessOrders: {
      count: { type: Number, default: 0 },
      earnings: { type: Number, default: 0 },
    },
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

payoutSchema.pre("save", function (next) {
  (this as any).updatedAt = new Date();
  next();
});

payoutSchema.index({ deliveryPersonnel: 1, weekStart: 1 }, { unique: true });

const Payout = mongoose.model("Payout", payoutSchema);
export default Payout;


