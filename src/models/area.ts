import mongoose from "mongoose";

const areaSchema = new mongoose.Schema(
  {
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Cluster",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    aliases: { type: [String], default: [] },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

areaSchema.index({ cluster: 1, name: 1 });

const Area = mongoose.models.Area || mongoose.model("Area", areaSchema);
export default Area;
