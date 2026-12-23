import mongoose, { Schema } from "mongoose";

/**
 * v1: host_pays only. each_pays needs MoMo payment intents (not live yet).
 */
const groupMemberSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, required: true },
    cartItems: [
      {
        menuItemId: { type: String, required: true },
        name: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
        price: { type: Number, required: true },
      },
    ],
    subtotal: { type: Number, default: 0 },
    paymentStatus: {
      type: String,
      enum: ["pending", "covered_by_host", "paid"],
      default: "pending",
    },
  },
  { _id: true }
);

const groupOrderSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true, uppercase: true },
    host: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    restaurant: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    closesAt: { type: Date, required: true },
    splitMode: { type: String, enum: ["host_pays"], default: "host_pays" },
    members: { type: [groupMemberSchema], default: [] },
    /** Set from the admin's delivery fees when the group opens and closes. */
    deliveryFee: { type: Number },
    status: {
      type: String,
      enum: ["open", "closed", "ordered", "cancelled"],
      default: "open",
      index: true,
    },
    placedOrder: { type: Schema.Types.ObjectId, ref: "Order", default: null },
  },
  { timestamps: true }
);

const GroupOrder = mongoose.models.GroupOrder || mongoose.model("GroupOrder", groupOrderSchema);

export default GroupOrder;
