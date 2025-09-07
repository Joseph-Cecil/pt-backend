import mongoose, { InferSchemaType } from "mongoose";

const menuItemSchema = new mongoose.Schema({
  _id: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    default: () => new mongoose.Types.ObjectId(),
  },
  name: { type: String, required: false },
  price: { type: Number, required: false },
});

export type MenuItemType = InferSchemaType<typeof menuItemSchema>;

// models/restaurant.js
const restaurantSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  restaurantName: { type: String, required: true },
  phoneNumber: { type: String, required: true }, // Add this line
  areaName: { type: String, required: true },
  location: { type: String, required: true },
  estimateDeliveryTime: { type: Number, required: false },
  cuisines: [{ type: String, required: true }],
  menuItems: [menuItemSchema],
  imageUrl: { type: String, required: true },
  lastUpdated: { type: Date, required: true },
  verified: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
});

const Restaurant = mongoose.model("Restaurant", restaurantSchema);
export default Restaurant;
