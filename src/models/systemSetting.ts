import mongoose, { Document, Schema } from "mongoose";

export interface SystemSettingDocument extends Document {
  isBannerEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const systemSettingSchema = new Schema<SystemSettingDocument>(
  {
    isBannerEnabled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const SystemSetting =
  mongoose.models.SystemSetting ||
  mongoose.model<SystemSettingDocument>("SystemSetting", systemSettingSchema);

export default SystemSetting;

