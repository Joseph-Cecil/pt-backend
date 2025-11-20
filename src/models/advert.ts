import mongoose, { Document, Schema } from "mongoose";

export interface AdvertDocument extends Document {
  imageUrl: string;
  title?: string;
  redirectLink?: string;
  order: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const advertSchema = new Schema<AdvertDocument>(
  {
    imageUrl: { type: String, required: true, trim: true },
    title: { type: String, trim: true },
    redirectLink: { type: String, trim: true },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const Advert =
  mongoose.models.Advert ||
  mongoose.model<AdvertDocument>("Advert", advertSchema);

export default Advert;

