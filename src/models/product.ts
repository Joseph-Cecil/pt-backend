import mongoose, { Schema, Document } from "mongoose";

export interface ProductDocument extends Document {
  name: string;
  brand?: string;
  price: number;
  category: string;
  description?: string;
  tags?: string[];
  imageUrl?: string;
  isActive: boolean;
  soldOut?: boolean;
  requiresAgeConfirm?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const productSchema = new Schema<ProductDocument>(
  {
    name: { type: String, required: true, trim: true },
    brand: { type: String, trim: true },
    price: { type: Number, required: true, min: 0 },
    category: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, trim: true },
    tags: [{ type: String }],
  imageUrl: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    soldOut: { type: Boolean, default: false, index: true },
    requiresAgeConfirm: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

const Product =
  mongoose.models.Product || mongoose.model<ProductDocument>("Product", productSchema);

export default Product;

