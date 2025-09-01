import express from "express";
import multer from "multer";
import MyRestaurantController from "../controllers/MyRestaurantController";
import { authenticate, authorize } from "../middleware/auth";
import { validateMyRestaurantRequest } from "../middleware/validation";

const router = express.Router();

const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, //5mb
  },
});

router.get(
  "/order",
  authenticate,
  authorize("shop_owner", "superadmin"),
  MyRestaurantController.getMyRestaurantOrders
);


router.patch("/order/:orderId/status", authenticate, authorize("shop_owner", "superadmin"), MyRestaurantController.updateOrderStatus)

// GET /api/my/restuarant
router.get("/", authenticate, authorize("customer", "delivery", "shop_owner", "superadmin"), MyRestaurantController.getMyRestaurant);


// /api/my/restaurant
router.post(
  "/",
  upload.single("imageFile"),
  validateMyRestaurantRequest,
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  MyRestaurantController.createMyRestaurant
);

router.put(
  "/",

  upload.single("imageFile"),
  validateMyRestaurantRequest,
  authenticate,
  authorize("shop_owner", "superadmin"),
  MyRestaurantController.updateMyRestaurant
);

export default router;
