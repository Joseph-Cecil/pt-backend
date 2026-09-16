import { Request, Response } from "express";
import Cluster from "../models/cluster";
import Area from "../models/area";
import { ensureLaunchGeo, findAreaByIdOrSlugOrName } from "../services/geo";
import { quoteDeliveryFeeGhs, NotServiceableError } from "../utils/deliveryFees";

export const listClusters = async (_req: Request, res: Response) => {
  try {
    await ensureLaunchGeo();
    const clusters = await Cluster.find().sort({ isLaunch: -1, name: 1 });
    return res.json(clusters);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list clusters" });
  }
};

export const listAreas = async (req: Request, res: Response) => {
  try {
    await ensureLaunchGeo();
    const clusterQ = (req.query.cluster as string) || "";
    const filter: Record<string, unknown> = { isActive: { $ne: false } };
    if (clusterQ) {
      const cluster = mongooseIsId(clusterQ)
        ? await Cluster.findById(clusterQ)
        : await Cluster.findOne({ slug: clusterQ });
      if (!cluster) return res.json([]);
      filter.cluster = cluster._id;
    }
    const areas = await Area.find(filter).populate("cluster").sort({ name: 1 });
    return res.json(areas);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list areas" });
  }
};

const mongooseIsId = (value: string) => /^[a-fA-F0-9]{24}$/.test(value);

export const quoteFee = async (req: Request, res: Response) => {
  try {
    const seller = await findAreaByIdOrSlugOrName(
      (req.query.sellerArea as string) || (req.query.from as string)
    );
    const deliverTo = await findAreaByIdOrSlugOrName(
      (req.query.deliverTo as string) || (req.query.to as string)
    );
    if (!seller || !deliverTo) {
      return res.status(400).json({ message: "Unknown area", serviceable: false });
    }
    if (String(seller.cluster) !== String(deliverTo.cluster)) {
      return res.status(400).json({
        message: "That drop-off is not serviceable from this shop",
        serviceable: false,
      });
    }
    let feeGhs: number;
    try {
      feeGhs = await quoteDeliveryFeeGhs(seller.slug, deliverTo.slug);
    } catch (err) {
      if (err instanceof NotServiceableError) {
        return res.status(400).json({
          message: err.message,
          serviceable: false,
        });
      }
      throw err;
    }
    return res.json({
      serviceable: true,
      feeGhs,
      sellerArea: { id: seller._id, name: seller.name, slug: seller.slug },
      deliverTo: { id: deliverTo._id, name: deliverTo.name, slug: deliverTo.slug },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to quote fee" });
  }
};
