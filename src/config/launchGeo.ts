/**
 * Launch geography for v1: one cluster, curated neighbourhoods, a hop matrix.
 *
 * Customers pick from this list; they do not type a new city into existence.
 * Madina / Adenta / Legon are outside this cluster and are not listed.
 */

export const FEE_MIN_GHS = 8;
export const FEE_MAX_GHS = 30;

export const LAUNCH_CLUSTER = {
  name: "North Accra",
  slug: "north-accra",
  isLaunch: true,
} as const;

export const LAUNCH_AREAS = [
  { slug: "palas-town", name: "Palas Town", aliases: ["palas", "palace town", "central area"] },
  { slug: "tesano", name: "Tesano", aliases: ["downtown"] },
  { slug: "abeka", name: "Abeka", aliases: ["west side"] },
  { slug: "achimota", name: "Achimota", aliases: [] },
  { slug: "pig-farm", name: "Pig Farm", aliases: ["pigfarm", "pig farm"] },
] as const;

export type LaunchAreaSlug = (typeof LAUNCH_AREAS)[number]["slug"];

/**
 * Symmetric GHS matrix keyed by area slug.
 * Same neighbourhood = ₵8. One hop ≈ ₵15. Edge of cluster ≈ ₵22–30.
 * A missing cell is not serviceable.
 */
export const FEE_MATRIX_GHS: Record<string, Record<string, number>> = {
  "palas-town": {
    "palas-town": 8,
    tesano: 15,
    abeka: 15,
    achimota: 22,
    "pig-farm": 15,
  },
  tesano: {
    "palas-town": 15,
    tesano: 8,
    abeka: 15,
    achimota: 22,
    "pig-farm": 22,
  },
  abeka: {
    "palas-town": 15,
    tesano: 15,
    abeka: 8,
    achimota: 15,
    "pig-farm": 15,
  },
  achimota: {
    "palas-town": 22,
    tesano: 22,
    abeka: 15,
    achimota: 8,
    "pig-farm": 22,
  },
  "pig-farm": {
    "palas-town": 15,
    tesano: 22,
    abeka: 15,
    achimota: 22,
    "pig-farm": 8,
  },
};

export const quoteFeeBySlug = (
  sellerSlug: string,
  deliverToSlug: string
): number | null => {
  const fee = FEE_MATRIX_GHS[sellerSlug]?.[deliverToSlug];
  if (typeof fee !== "number" || !Number.isFinite(fee)) return null;
  if (fee < FEE_MIN_GHS || fee > FEE_MAX_GHS) return null;
  return fee;
};
