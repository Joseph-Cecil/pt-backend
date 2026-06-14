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

// GET /api/my/restuarant
router.get("/", authenticate, authorize("customer", "delivery", "shop_owner", "superadmin"), MyRestaurantController.getMyRestaurant);


// /api/my/restaurant
router.post(
  "/",
  upload.single("imageFile"),
  handleMulterError,
  validateMyRestaurantRequest,
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  MyRestaurantController.createMyRestaurant
);

router.put(
  "/",
  upload.single("imageFile"),
  handleMulterError,
  validateMyRestaurantRequest,
  authenticate,
  authorize("shop_owner", "superadmin"),
  MyRestaurantController.updateMyRestaurant
);

export default router;
