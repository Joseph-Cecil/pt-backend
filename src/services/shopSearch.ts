import mongoose from "mongoose";
import type { AreaDoc } from "./geo";

export type BuyFromMode = "same" | "any" | { areaId: string };

export const parseBuyFrom = (raw: string | undefined): BuyFromMode => {
  if (!raw || raw === "same") return "same";
  if (raw === "any") return "any";
  return { areaId: raw };
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const nameMatch = (area: AreaDoc) =>
  new RegExp(
    `^(${[area.name, ...(area.aliases || [])].map(escapeRegex).join("|")})$`,
    "i"
  );

/**
 * Mongo filter for public shop search.
 * Cross-cluster buy-from is refused by the caller before this runs.
 */
export const shopGeoFilter = (opts: {
  deliverTo: AreaDoc;
  buyFrom: BuyFromMode;
  clusterAreas: AreaDoc[];
  buyFromArea?: AreaDoc | null;
}): Record<string, unknown> => {
  const deliverToId = new mongoose.Types.ObjectId(String(opts.deliverTo._id));
  const clusterIds = opts.clusterAreas.map((a) => new mongoose.Types.ObjectId(String(a._id)));

  if (opts.buyFrom === "same") {
    return {
      $or: [
        { areaId: deliverToId },
        { areaId: null, areaName: nameMatch(opts.deliverTo) },
        { areaId: { $exists: false }, areaName: nameMatch(opts.deliverTo) },
      ],
    };
  }

  if (opts.buyFrom === "any") {
    const legacyNameClauses = opts.clusterAreas.flatMap((area) => [
      { areaId: null, areaName: nameMatch(area) },
      { areaId: { $exists: false }, areaName: nameMatch(area) },
    ]);
    return {
      $or: [
        { deliveryAreaIds: deliverToId },
        { areaId: { $in: clusterIds } },
        ...legacyNameClauses,
      ],
    };
  }

  const sellerArea = opts.buyFromArea;
  if (!sellerArea) {
    return { _id: { $in: [] } };
  }
  const sellerId = new mongoose.Types.ObjectId(String(sellerArea._id));
  return {
    $or: [
      { areaId: sellerId },
      { areaId: null, areaName: nameMatch(sellerArea) },
      { areaId: { $exists: false }, areaName: nameMatch(sellerArea) },
    ],
  };
};

/** Paid shop-list boost sits at the head of results, labelled Sponsored. */
export const prependSponsored = <T extends { _id: unknown }>(
  rows: T[],
  sponsored: T | null | undefined
): Array<T & { sponsored?: boolean }> => {
  if (!sponsored) return rows.map((row) => ({ ...row, sponsored: false }));
  const id = String(sponsored._id);
  const rest = rows.filter((row) => String(row._id) !== id);
  return [{ ...sponsored, sponsored: true }, ...rest.map((row) => ({ ...row, sponsored: false }))];
};
