import express, { Request, Response, NextFunction } from "express";
import multer from "multer";
import MyRestaurantController from "../controllers/MyRestaurantController";
import { authenticate, authorize } from "../middleware/auth";
import { validateMyRestaurantRequest } from "../middleware/validation";

const router = express.Router();

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only JPEG, PNG, and WebP images are allowed"));
    }
  },
});

// Translate multer errors into clean JSON responses
const handleMulterError = (err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError || err?.message?.includes("images are allowed")) {
    return res.status(400).json({ message: err.message });
  }
  next(err);
};

router.get(
  "/order",
  authenticate,
  authorize("shop_owner", "superadmin"),
  MyRestaurantController.getMyRestaurantOrders
);


router.patch("/order/:orderId/status", authenticate, authorize("shop_owner", "superadmin"), MyRestaurantController.updateOrderStatus)

router.post(
  "/order/:orderId/reject",
  authenticate,
  authorize("shop_owner", "superadmin"),
  MyRestaurantController.rejectOrder
)

// Shop confirms the real cost of customer-described items. The assigned
// rider may also confirm once, at the counter, while prices are unconfirmed.
router.patch(
  "/order/:orderId/custom-prices",
  authenticate,
  authorize("shop_owner", "superadmin", "delivery"),
  MyRestaurantController.confirmCustomItemPrices
)

// GET /api/my/restuarant
router.get("/", authenticate, authorize("customer", "delivery", "shop_owner", "superadmin"), MyRestaurantController.getMyRestaurant);


// /api/my/restaurant
router.post(
  "/",
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  upload.single("imageFile"),
  handleMulterError,
  validateMyRestaurantRequest,
  MyRestaurantController.createMyRestaurant
);

router.put(
  "/",
  authenticate,
  authorize("shop_owner", "superadmin"),
  upload.single("imageFile"),
  handleMulterError,
  validateMyRestaurantRequest,
  MyRestaurantController.updateMyRestaurant
);

export default router;
