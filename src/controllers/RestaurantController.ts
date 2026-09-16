import { Request, Response, response } from "express";
import Restaurant from "../models/restaurant";
import Area from "../models/area";
import { safeCaseInsensitiveRegex } from "../utils/regex";
import { getPagination, buildPagination } from "../utils/pagination";
import { ensureLaunchGeo, findAreaByIdOrSlugOrName } from "../services/geo";
import { parseBuyFrom, shopGeoFilter, prependSponsored } from "../services/shopSearch";
import AdCampaign from "../models/adCampaign";
import { logger } from "../utils/logger";

const PUBLIC_SHOP_FILTER = { verified: true, disabled: { $ne: true } };

const getRestaurant = async (req:Request, res:Response) => {
  try {
    const restaurantId = req.params.restaurantId;

    const restaurant = await Restaurant.findOne({ _id: restaurantId, ...PUBLIC_SHOP_FILTER });
    if(!restaurant) {
      return res.status(404).json({message: "Shop not found"})
    }

    res.json(restaurant);
  
  } catch (error) {
    console.log(error);
    res.status(500).json({message: "something went wrong"})
  }
}

const getAllShops = async (req: Request, res:Response) => {
  try {
    const { page, limit, skip } = getPagination(req, 100);
    const [restaurants, total] = await Promise.all([
      Restaurant.find().sort({ lastUpdated: -1 }).skip(skip).limit(limit),
      Restaurant.countDocuments(),
    ]);

    // An empty collection is a valid result, not a 404 — find() never returns
    // null, so the old guard could not fire anyway.
    res.json({ shops: restaurants, pagination: buildPagination(total, page, limit) });
  } catch (error) {
    console.log(error);
    res.status(500).json({message: "Something went wrong"});
  }
}

const searchRestaurants = async (req: Request, res: Response) => {
  try {
    const areaName = req.params.areaName;

    const searchQuery = (req.query.searchQuery as string) || "";
    const selectedCuisines = (req.query.selectedCuisines as string) || "";
    const sortOption = (req.query.sortOption as string) || "lastUpdated";
    const page = parseInt(req.query.page as string) || 1;

    let query: any = {};

    query["areaName"] = safeCaseInsensitiveRegex(areaName);
    query["verified"] = true;
    query["disabled"] = { $ne: true };
    const cityCheck = await Restaurant.countDocuments(query);
    if (cityCheck === 0) {
      return res.status(404).json({
        data: [],
        pagination: {
            total: 0,
            page: 1,
            pages: 1,
        }
      });
    }

    if (selectedCuisines) {
      const cuisinesArray = selectedCuisines
        .split(",")
        .map((cuisine) => safeCaseInsensitiveRegex(cuisine));

      query["cuisines"] = { $all: cuisinesArray };
    }

    if (searchQuery) {
      const searchRegex = safeCaseInsensitiveRegex(searchQuery);
      query["$or"] = [
        { restaurantName: searchRegex },
        { cuisines: { $in: [searchRegex] } },
      ];
    }

    const pageSize = 10;
    const skip = (page - 1) * pageSize;

    const restaurants = await Restaurant.find(query)
      .sort({ [sortOption]: 1 })
      .skip(skip)
      .limit(pageSize)
      .lean();

      const total = await Restaurant.countDocuments(query);

      const response = {
        data: restaurants,
        pagination: {
            total,
            page,
            pages: Math.ceil(total / pageSize),
        }
      }

      res.json(response);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Something went wrong" });
  }
};

const searchDirectory = async (req: Request, res: Response) => {
  try {
    const deliverToRaw = ((req.query.deliverTo as string) || "").trim();
    const browseAll =
      !deliverToRaw ||
      deliverToRaw.toLowerCase() === "all" ||
      deliverToRaw.toLowerCase() === "anywhere";

    await ensureLaunchGeo();

    const buyFromRaw = req.query.buyFrom as string | undefined;
    const buyFrom = parseBuyFrom(buyFromRaw);
    const searchQuery = (req.query.q as string) || (req.query.searchQuery as string) || "";
    const selectedCuisines = (req.query.selectedCuisines as string) || "";
    const sortOption = (req.query.sortOption as string) || "lastUpdated";
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = 10;
    const skip = (page - 1) * pageSize;

    let geoFilter: Record<string, unknown> = {};
    let deliverTo: Awaited<ReturnType<typeof findAreaByIdOrSlugOrName>> = null;
    let buyFromArea = null;

    if (!browseAll) {
      deliverTo = await findAreaByIdOrSlugOrName(deliverToRaw);
      if (!deliverTo) {
        return res.status(400).json({
          message: "Unknown delivery area",
          data: [],
          pagination: { total: 0, page: 1, pages: 1 },
        });
      }

      const clusterAreas = await Area.find({
        cluster: deliverTo.cluster,
        isActive: { $ne: false },
      }).lean();

      if (typeof buyFrom === "object") {
        buyFromArea = await findAreaByIdOrSlugOrName(buyFrom.areaId);
        if (!buyFromArea) {
          return res.status(400).json({ message: "Unknown buy-from area" });
        }
        if (String(buyFromArea.cluster) !== String(deliverTo.cluster)) {
          return res.status(400).json({
            message: "That shop area is outside the cluster we can reach",
          });
        }
      }

      geoFilter = shopGeoFilter({
        deliverTo,
        buyFrom,
        clusterAreas: clusterAreas as any,
        buyFromArea,
      });
    }

    const query: any = {
      ...PUBLIC_SHOP_FILTER,
      isOpen: { $ne: false },
      ...geoFilter,
    };

    if (selectedCuisines) {
      query.cuisines = {
        $all: selectedCuisines.split(",").map((c) => safeCaseInsensitiveRegex(c)),
      };
    }

    if (searchQuery) {
      const searchRegex = safeCaseInsensitiveRegex(searchQuery);
      query.$and = [
        {
          $or: [
            { restaurantName: searchRegex },
            { category: searchRegex },
            { cuisines: { $in: [searchRegex] } },
            { "menuItems.name": searchRegex },
            { "menuItems.description": searchRegex },
          ],
        },
      ];
    }

    const sortField = ["lastUpdated", "restaurantName", "prepTimeMinutes", "acceptRate"].includes(
      sortOption
    )
      ? sortOption
      : "lastUpdated";

    const [restaurants, total] = await Promise.all([
      Restaurant.find(query)
        .sort({ [sortField]: sortField === "restaurantName" ? 1 : -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
      Restaurant.countDocuments(query),
    ]);

    if (total === 0 && searchQuery.trim()) {
      logger.info(
        { q: searchQuery.trim(), deliverTo: browseAll ? "all" : deliverTo?.slug },
        "shop search zero results"
      );
    }

    let sponsoredShop = null;
    if (!searchQuery.trim() || total > 0) {
      const now = new Date();
      const adMatch: Record<string, unknown> = {
        placement: "shop_list",
        paymentStatus: "paid",
        status: { $in: ["running", "scheduled"] },
        startsAt: { $lte: now },
        endsAt: { $gte: now },
      };
      if (deliverTo) {
        adMatch.$or = [{ area: deliverTo.name }, { area: null }];
      }
      const ad = await AdCampaign.findOne(adMatch)
        .sort({ impressions: 1 })
        .select("vendor")
        .lean<{ vendor?: unknown } | null>();
      if (ad?.vendor) {
        sponsoredShop = await Restaurant.findOne({
          _id: ad.vendor,
          ...PUBLIC_SHOP_FILTER,
          isOpen: { $ne: false },
        }).lean();
      }
    }

    const data = prependSponsored(restaurants as { _id: unknown }[], sponsoredShop);

    return res.json({
      data,
      deliverTo: browseAll
        ? { id: "all", name: "All areas", slug: "all" }
        : { id: deliverTo!._id, name: deliverTo!.name, slug: deliverTo!.slug },
      buyFrom: browseAll
        ? "any"
        : buyFrom === "any"
          ? "any"
          : buyFrom === "same"
            ? "same"
            : String(buyFromArea?._id),
      pagination: { total, page, pages: Math.ceil(total / pageSize) || 1 },
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

const getAreas = async (req: Request, res: Response) => {
  try {
    await ensureLaunchGeo();
    const directory = await Area.find({ isActive: { $ne: false } }).sort({ name: 1 }).select("name");
    if (directory.length > 0) {
      return res.json(directory.map((a) => a.name));
    }
    const areas = await Restaurant.distinct("areaName", PUBLIC_SHOP_FILTER);
    return res.json(areas);
  } catch (err) {
    console.log(err);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

const getShopsByArea = async (req: Request, res: Response) => {
  try {
    const { areaName } = req.params;
    const shops = await Restaurant.find({
      areaName: safeCaseInsensitiveRegex(areaName),
      ...PUBLIC_SHOP_FILTER,
    }).select("_id restaurantName areaName");
    return res.json(shops);
  } catch (err) {
    console.log(err);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export default {getRestaurant, searchRestaurants, searchDirectory, getAllShops, getAreas, getShopsByArea }
