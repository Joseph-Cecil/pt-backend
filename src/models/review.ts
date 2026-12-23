import mongoose, { Document, Schema } from "mongoose";

export type ReviewStatus = "pending" | "approved" | "rejected";

export interface IReview extends Document {
  user?: mongoose.Types.ObjectId | null;
  order?: mongoose.Types.ObjectId | null;
  restaurant?: mongoose.Types.ObjectId | null;
  authorName: string;
  shopName?: string;
  areaName?: string;
  serviceType?: string;
  score: number;
  riderScore?: number;
  comment: string;
  verifiedOrder: boolean;
  status: ReviewStatus;
  featured: boolean;
  reviewedBy?: mongoose.Types.ObjectId | null;
  reviewedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", default: null },
    order: { type: Schema.Types.ObjectId, ref: "Order", default: null, index: true },
    restaurant: { type: Schema.Types.ObjectId, ref: "Restaurant", default: null },
    authorName: { type: String, required: true, trim: true, maxlength: 80 },
    shopName: { type: String, trim: true, maxlength: 120 },
    areaName: { type: String, trim: true, maxlength: 80 },
    serviceType: { type: String, trim: true, maxlength: 60 },
    score: { type: Number, required: true, min: 1, max: 5 },
    riderScore: { type: Number, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 1000 },
    verifiedOrder: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    featured: { type: Boolean, default: false },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

reviewSchema.index({ status: 1, featured: -1, createdAt: -1 });

const Review = mongoose.model<IReview>("Review", reviewSchema);

export default Review;
