import { Request, Response, response } from "express";
import Restaurant from "../models/restaurant";

const getRestaurant = async (req:Request, res:Response) => {
  try {
    const restaurantId = req.params.restaurantId;

    const restaurant = await Restaurant.findById(restaurantId);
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
    const restaurants = await Restaurant.find();

    if(!restaurants){
      return res.status(404).json({message:"No Shops Found"});
    }

    res.json(restaurants);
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

    query["areaName"] = new RegExp(areaName, "i");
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
        .map((cuisine) => new RegExp(cuisine, "i"));

      query["cuisines"] = { $all: cuisinesArray };
    }

    if (searchQuery) {
      const searchRegex = new RegExp(searchQuery, "i");
      query["$or"] = [
        { restaurantName: searchRegex },
        { cuisines: { $in: [searchRegex] } },
      ];
    }

    const pageSize = 10;
    const skip = (page - 1) * pageSize;

    // Only show verified and not disabled shops to public search
    query["verified"] = true;
    query["disabled"] = { $ne: true };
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

const getAreas = async (req: Request, res: Response) => {
  try {
    const areas = await Restaurant.distinct("areaName");
    return res.json(areas);
  } catch (err) {
    console.log(err);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

const getShopsByArea = async (req: Request, res: Response) => {
  try {
    const { areaName } = req.params;
    const shops = await Restaurant.find({ areaName: new RegExp(areaName, "i") }).select("_id restaurantName areaName");
    return res.json(shops);
  } catch (err) {
    console.log(err);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export default {getRestaurant, searchRestaurants, getAllShops, getAreas, getShopsByArea }
