import mongoose from "mongoose";
import Area from "../models/area";
import Cluster from "../models/cluster";
import { LAUNCH_AREAS, LAUNCH_CLUSTER } from "../config/launchGeo";

export type AreaDoc = {
  _id: mongoose.Types.ObjectId;
  name: string;
  slug: string;
  aliases: string[];
  isActive: boolean;
  cluster: mongoose.Types.ObjectId;
};

export const slugify = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const ensureLaunchGeo = async (): Promise<{
  cluster: mongoose.Document & { _id: mongoose.Types.ObjectId; slug: string };
  areas: AreaDoc[];
}> => {
  const cluster = await Cluster.findOneAndUpdate(
    { slug: LAUNCH_CLUSTER.slug },
    {
      $set: {
        name: LAUNCH_CLUSTER.name,
        slug: LAUNCH_CLUSTER.slug,
        isLaunch: LAUNCH_CLUSTER.isLaunch,
      },
    },
    { upsert: true, new: true }
  );

  const areas: AreaDoc[] = [];
  for (const spec of LAUNCH_AREAS) {
    const area = await Area.findOneAndUpdate(
      { slug: spec.slug },
      {
        $set: {
          cluster: cluster._id,
          name: spec.name,
          slug: spec.slug,
          aliases: [...spec.aliases],
          isActive: true,
        },
      },
      { upsert: true, new: true }
    );
    areas.push(area.toObject() as AreaDoc);
  }

  return { cluster, areas };
};

export const findAreaByIdOrSlugOrName = async (
  value: string | null | undefined
): Promise<AreaDoc | null> => {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (mongoose.Types.ObjectId.isValid(trimmed) && trimmed.length === 24) {
    const byId = await Area.findOne({ _id: trimmed, isActive: { $ne: false } }).lean();
    if (byId) return byId as AreaDoc;
  }

  const slug = slugify(trimmed);
  const bySlug = await Area.findOne({ slug, isActive: { $ne: false } }).lean();
  if (bySlug) return bySlug as AreaDoc;

  const byName = await Area.findOne({
    isActive: { $ne: false },
    $or: [
      { name: new RegExp(`^${escapeRegex(trimmed)}$`, "i") },
      { aliases: new RegExp(`^${escapeRegex(trimmed)}$`, "i") },
    ],
  }).lean();
  return (byName as AreaDoc) || null;
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const areaIdsInCluster = async (
  clusterId: mongoose.Types.ObjectId | string
): Promise<string[]> => {
  const areas = await Area.find({ cluster: clusterId, isActive: { $ne: false } }).select("_id");
  return areas.map((a) => String(a._id));
};

export const makeReferralCode = (name?: string): string => {
  const base =
    (name || "AGO")
      .replace(/[^A-Za-z]/g, "")
      .slice(0, 8)
      .toUpperCase() || "AGO";
  const suffix = Math.floor(10 + Math.random() * 90);
  return `${base}${suffix}`;
};
