import mongoose from "mongoose";

const clusterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    isLaunch: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

const Cluster = mongoose.models.Cluster || mongoose.model("Cluster", clusterSchema);
export default Cluster;
