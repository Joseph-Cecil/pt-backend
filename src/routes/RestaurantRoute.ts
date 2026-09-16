import express from "express";
import { param } from "express-validator";
import RestaurantController from "../controllers/RestaurantController";
import { authenticate, authorize } from "../middleware/auth";

const router = express.Router();

// Specific routes first
router.get("/search", RestaurantController.searchDirectory);
router.get(
    "/search/:areaName",
    param("areaName")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("AreaName parameter must be a valid string"),
    RestaurantController.searchRestaurants
);

router.get("/areas", RestaurantController.getAreas);
router.get("/areas/:areaName/shops", RestaurantController.getShopsByArea);
router.get("/all", authenticate, authorize("superadmin"), RestaurantController.getAllShops);

// Dynamic route last
router.get("/:restaurantId", param("restaurantId")
.isString()
.trim()
.notEmpty()
.withMessage("ShopId parameter must be a valid string"), RestaurantController.getRestaurant);

export default router