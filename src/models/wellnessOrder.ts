import mongoose, { Schema, Document } from "mongoose";
import { settledAtPlugin } from "./plugins/settledAt";

export type WellnessOrderStatus =
  | "pending"
  | "processing"
  | "packaging"
  | "dispatched"
  | "delivered"
  | "cancelled";

export interface WellnessOrderItem {
  productId?: mongoose.Types.ObjectId;
  productName: string;
  productBrand?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface WellnessStatusHistoryEntry {
  status: WellnessOrderStatus;
  changedAt: Date;
  note?: string;
}

export interface WellnessOrderDocument extends Document {
  items: WellnessOrderItem[];
  deliveryAddress: string;
  phoneNumber: string;
  isDiscretePackaging: boolean;
  notes?: string;
  customRequest?: string;
  subtotal: number;
  deliveryFee: number;
  promoCode?: string | null;
  promoDiscountGhs?: number;
  totalAmount: number;
  user?: mongoose.Types.ObjectId;
  deliveryPersonnel?: mongoose.Types.ObjectId;
  trackingId: string;
  hiddenFromHistory?: boolean;
  status: WellnessOrderStatus;
  statusHistory: WellnessStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const wellnessOrderItemSchema = new Schema<WellnessOrderItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product" },
    productName: { type: String, required: true },
    productBrand: { type: String },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
  },
  { _id: false }
);

const statusHistorySchema = new Schema<WellnessStatusHistoryEntry>(
  {
    status: {
      type: String,
      enum: ["pending", "processing", "packaging", "dispatched", "delivered", "cancelled"],
      required: true,
    },
    changedAt: { type: Date, default: Date.now },
    note: { type: String },
  },
  { _id: false }
);

const wellnessOrderSchema = new Schema<WellnessOrderDocument>(
  {
    items: { type: [wellnessOrderItemSchema], default: [] },
    deliveryAddress: { type: String, required: true },
    phoneNumber: { type: String, required: true },
    isDiscretePackaging: { type: Boolean, default: true },
    notes: { type: String },
    customRequest: { type: String },
    subtotal: { type: Number, required: true },
    deliveryFee: { type: Number, required: true },
    promoCode: { type: String, default: null },
    promoDiscountGhs: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true },
    // Set when the order is placed by a signed-in customer, so it can appear in
    // their order list and they can be notified. Anonymous orders leave it null.
    user: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    deliveryPersonnel: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    trackingId: { type: String, required: true, unique: true, index: true },
    hiddenFromHistory: { type: Boolean, default: false, index: true },
    status: {
      type: String,
      enum: ["pending", "processing", "packaging", "dispatched", "delivered", "cancelled"],
      default: "pending",
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: () => [{ status: "pending", changedAt: new Date() }],
    },
  },
  { timestamps: true }
);

wellnessOrderSchema.plugin(settledAtPlugin, { statuses: ["delivered"] });

const WellnessOrder =
  mongoose.models.WellnessOrder ||
  mongoose.model<WellnessOrderDocument>("WellnessOrder", wellnessOrderSchema);

export default WellnessOrder;

