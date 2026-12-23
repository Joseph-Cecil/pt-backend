import { v2 as cloudinary } from "cloudinary";
import StaticOrder from "../models/staticOrder";
import { logger } from "../utils/logger";

// Configure here (idempotent) so cleanup also works from workers/scripts
// that never boot index.ts, where cloudinary.config() normally happens.
// Read process.env directly (no config/env import) so unit tests of the
// pure helpers stay hermetic and don't trigger full env validation.
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * Derive a Cloudinary public id from a delivery URL, e.g.
 * https://res.cloudinary.com/<cloud>/image/upload/v123/static-orders/abc.jpg
 *   -> "static-orders/abc"
 * Returns null for anything that is not a Cloudinary upload URL.
 */
export const parseCloudinaryPublicId = (url: string): string | null => {
  const match = url.match(
    /\/res\.cloudinary\.com\/[^/]+\/(?:image|video|raw)\/upload\/(?:v\d+\/)?(.+?)(?:\.[^./]+)?$/
  );
  return match?.[1] ? decodeURIComponent(match[1]) : null;
};

const resourceTypeForUrl = (url: string): "image" | "video" | "raw" => {
  if (url.includes("/video/upload/")) return "video";
  if (url.includes("/raw/upload/")) return "raw";
  return "image";
};

const destroyAsset = async (url: string, storedPublicId?: string | null) => {
  const publicId = storedPublicId || parseCloudinaryPublicId(url);
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceTypeForUrl(url),
    });
  } catch (err) {
    // Best-effort: clearing the DB ref is the priority (512MB Mongo budget).
    // A failed destroy only leaves an orphan in Cloudinary, never bloat in Mongo.
    logger.warn({ err, publicId }, "static media cleanup: Cloudinary destroy failed");
  }
};

/**
 * Delete expired customer media (photos + voice notes) from Cloudinary and
 * clear the URL refs from Mongo. The order record itself (tracking, status,
 * amounts) is kept — it is a few hundred bytes. Runs on a timer from index.ts.
 */
export const cleanupExpiredStaticMedia = async (
  now: Date = new Date(),
  limit = 100
): Promise<{ scanned: number; cleaned: number; assetsDeleted: number }> => {
  const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const rows = await StaticOrder.find({
    $and: [
      {
        $or: [
          { mediaExpiresAt: { $ne: null, $lte: now } },
          // Legacy orders created before mediaExpiresAt existed: expire by age.
          { mediaExpiresAt: null, createdAt: { $lte: threeDaysAgo } },
        ],
      },
      {
        $or: [
          { voiceNoteUrl: { $ne: null } },
          { photoUrls: { $exists: true, $ne: [] } },
        ],
      },
    ],
  })
    .select("_id voiceNoteUrl voiceNotePublicId photoUrls photoPublicIds")
    .limit(limit)
    .lean();

  let cleaned = 0;
  let assetsDeleted = 0;

  for (const row of rows) {
    const photos: string[] = Array.isArray(row.photoUrls) ? row.photoUrls : [];
    const photoIds: string[] = Array.isArray((row as any).photoPublicIds)
      ? (row as any).photoPublicIds
      : [];

    if (row.voiceNoteUrl) {
      await destroyAsset(row.voiceNoteUrl, (row as any).voiceNotePublicId);
      assetsDeleted += 1;
    }
    for (let i = 0; i < photos.length; i += 1) {
      await destroyAsset(photos[i], photoIds[i]);
      assetsDeleted += 1;
    }

    await StaticOrder.updateOne(
      { _id: row._id },
      {
        $set: {
          voiceNoteUrl: null,
          voiceNotePublicId: null,
          photoUrls: [],
          photoPublicIds: [],
        },
      }
    );
    cleaned += 1;
  }

  if (cleaned > 0) {
    logger.info(
      { cleaned, assetsDeleted },
      "static media cleanup: expired photos/voice notes removed"
    );
  }

  return { scanned: rows.length, cleaned, assetsDeleted };
};
