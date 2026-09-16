import mongoose from "mongoose";

const savedAddressSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    label: { type: String, required: true, trim: true, maxlength: 40 },
    areaId: { type: mongoose.Schema.Types.ObjectId, ref: "Area", default: null },
    areaName: { type: String, required: true, trim: true },
    streetName: { type: String, required: true, trim: true },
    houseNumber: { type: String, required: true, trim: true },
    landmark: { type: String, default: "", trim: true },
    riderNote: { type: String, default: "", trim: true },
    isDefault: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

savedAddressSchema.index({ user: 1, isDefault: 1 });

const SavedAddress =
  mongoose.models.SavedAddress || mongoose.model("SavedAddress", savedAddressSchema);
export default SavedAddress;
