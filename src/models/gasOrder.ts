import mongoose, { Schema, Document } from "mongoose";
import { settledAtPlugin } from "./plugins/settledAt";

export type GasOrderStatus =
  | "pending"
  | "processing"
  | "enroute"
  | "delivered"
  | "cancelled";

export interface GasOrderItem {
  size: string;
  quantity: number;
  brandPreference?: string;
  exchangeCylinder: boolean;
  /** Customer-requested fill in GHS (partial or full). */
  fillAmountGhs?: number;
  pricePerUnit: number;
  subtotal: number;
  cylinderFee: number;
}

export interface StatusHistoryEntry {
  status: GasOrderStatus;
  changedAt: Date;
  note?: string;
}

export interface GasOrderDocument extends Document {
  items: GasOrderItem[];
  deliveryAddress: string;
  phoneNumber: string;
  notes?: string;
  paymentMethod?: string;
  subtotal: number;
  deliveryFee: number;
  promoCode?: string | null;
  promoDiscountGhs?: number;
  cylinderFees: number;
  totalAmount: number;
  user?: mongoose.Types.ObjectId;
  deliveryPersonnel?: mongoose.Types.ObjectId;
  trackingId: string;
  status: GasOrderStatus;
  statusHistory: StatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const gasOrderItemSchema = new Schema<GasOrderItem>(
  {
    size: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    brandPreference: { type: String },
    exchangeCylinder: { type: Boolean, default: true },
    fillAmountGhs: { type: Number, min: 0 },
    pricePerUnit: { type: Number, required: true },
    subtotal: { type: Number, required: true },
    cylinderFee: { type: Number, default: 0 },
  },
  { _id: false }
);

const statusHistorySchema = new Schema<StatusHistoryEntry>(
  {
    status: {
      type: String,
      enum: ["pending", "processing", "enroute", "delivered", "cancelled"],
      required: true,
    },
    changedAt: { type: Date, default: Date.now },
    note: { type: String },
  },
  { _id: false }
);

const gasOrderSchema = new Schema<GasOrderDocument>(
  {
    items: { type: [gasOrderItemSchema], required: true },
    deliveryAddress: { type: String, required: true },
    phoneNumber: { type: String, required: true },
    notes: { type: String },
    paymentMethod: { type: String, default: "cash" },
    subtotal: { type: Number, required: true },
    deliveryFee: { type: Number, required: true },
    promoCode: { type: String, default: null },
    promoDiscountGhs: { type: Number, default: 0, min: 0 },
    cylinderFees: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    // Set when the order is placed by a signed-in customer, so it can appear in
    // their order list and they can be notified. Anonymous orders leave it null.
    user: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    deliveryPersonnel: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    trackingId: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ["pending", "processing", "enroute", "delivered", "cancelled"],
      default: "pending",
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: () => [{ status: "pending", changedAt: new Date() }],
    },
  },
  { timestamps: true }
);

gasOrderSchema.plugin(settledAtPlugin, { statuses: ["delivered"] });

const GasOrder =
  mongoose.models.GasOrder || mongoose.model<GasOrderDocument>("GasOrder", gasOrderSchema);

export default GasOrder;

