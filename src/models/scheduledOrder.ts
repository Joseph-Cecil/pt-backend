import mongoose, { Schema } from "mongoose";

const scheduledOrderSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    restaurant: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    cartItems: [
      {
        menuItemId: { type: String, required: true },
        name: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
        price: { type: Number, required: true },
      },
    ],
    deliveryDetails: {
      email: { type: String, default: "" },
      name: { type: String, required: true },
      phoneNumber: { type: String, required: true },
      areaName: { type: String, required: true },
      streetName: { type: String, required: true },
      houseNumber: { type: String, required: true },
    },
    cadence: { type: String, enum: ["once", "weekly", "monthly"], required: true },
    daysOfWeek: { type: [Number], default: [] },
    dayOfMonth: { type: Number, min: 1, max: 31 },
    timeOfDay: { type: String, required: true }, // "12:30"
    nextRunAt: { type: Date, required: true, index: true },
    active: { type: Boolean, default: true, index: true },
    priority: { type: Boolean, default: true },
    tipGhs: { type: Number, default: 0, min: 0 },
    lastMaterializedOrder: { type: Schema.Types.ObjectId, ref: "Order", default: null },
  },
  { timestamps: true }
);

const ScheduledOrder =
  mongoose.models.ScheduledOrder || mongoose.model("ScheduledOrder", scheduledOrderSchema);

export default ScheduledOrder;
