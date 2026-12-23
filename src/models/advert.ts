import mongoose, { Document, Schema } from "mongoose";
import { FESTIVE_THEME_IDS, type FestiveThemeId } from "../config/festiveThemes";

export interface AdvertDocument extends Document {
  /** Built-in artwork. When set, imageUrl is only a stored fallback. */
  festiveTheme?: FestiveThemeId | null;
  imageUrl?: string;
  /** Optional run window. Unset means it shows whenever isActive is on. */
  startsAt?: Date | null;
  endsAt?: Date | null;
  title?: string;
  redirectLink?: string;
  order: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const advertSchema = new Schema<AdvertDocument>(
  {
    festiveTheme: { type: String, enum: [...FESTIVE_THEME_IDS, null], default: null },
    imageUrl: {
      type: String,
      required: function (this: AdvertDocument) {
        return !this.festiveTheme;
      },
      trim: true,
    },
    title: { type: String, trim: true },
    redirectLink: { type: String, trim: true },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const Advert =
  mongoose.models.Advert ||
  mongoose.model<AdvertDocument>("Advert", advertSchema);

export default Advert;

