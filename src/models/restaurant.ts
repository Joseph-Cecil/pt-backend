import mongoose, { InferSchemaType } from "mongoose";

const menuItemSchema = new mongoose.Schema({
  _id: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    default: () => new mongoose.Types.ObjectId(),
  },
  name: { type: String, required: false },
  price: { type: Number, required: false },
  imageUrl: { type: String, default: "" },
  description: { type: String, default: "" },
  soldOut: { type: Boolean, default: false },
  soldOutUntil: { type: Date, default: null },
  category: { type: String, default: "" },
  soldCount30d: { type: Number, default: 0, min: 0 },
});

const momoPayoutSchema = new mongoose.Schema(
  {
    network: { type: String, default: "" },
    number: { type: String, default: "" },
    accountName: { type: String, default: "" },
  },
  { _id: false }
);

export type MenuItemType = InferSchemaType<typeof menuItemSchema>;

// models/restaurant.js
const restaurantSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  restaurantName: { type: String, required: true },
  phoneNumber: { type: String, required: true }, // Add this line
  areaName: { type: String, required: true },
  areaId: { type: mongoose.Schema.Types.ObjectId, ref: "Area", default: null, index: true },
  deliveryAreaIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Area" }],
  location: { type: String, required: true },
  estimateDeliveryTime: { type: Number, required: false },
  prepTimeMinutes: { type: Number, default: 20 },
  openingHours: {
    open: { type: String, default: "06:00" },
    close: { type: String, default: "20:00" },
    days: { type: [String], default: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] },
  },
  // Left out of every query unless asked for with "+momoPayout": shops are
  // served publicly and inside customer orders.
  momoPayout: { type: momoPayoutSchema, default: () => ({}), select: false },
  isOpen: { type: Boolean, default: true },
  category: { type: String, default: "" },
  acceptRate: { type: Number, default: 1, min: 0, max: 1 },
  rejectionRate: { type: Number, default: 0, min: 0, max: 1 },
  /** Rolling average minutes from accept → ready (shopConfirmed). */
  avgPrepMinutes: { type: Number, default: 20, min: 0 },
  cuisines: [{ type: String, required: true }],
  menuItems: [menuItemSchema],
  imageUrl: { type: String, required: true },
  lastUpdated: { type: Date, required: true },
  verified: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
});

restaurantSchema.index({ areaId: 1, verified: 1, disabled: 1 });
restaurantSchema.index({ deliveryAreaIds: 1 });
restaurantSchema.index(
  {
    restaurantName: "text",
    category: "text",
    "menuItems.name": "text",
    "menuItems.description": "text",
  },
  { name: "shop_item_text" }
);

const Restaurant = mongoose.model("Restaurant", restaurantSchema);
export default Restaurant;
