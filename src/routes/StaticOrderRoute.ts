import express, { Request, Response, NextFunction } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import StaticOrderController, {
  getMyStaticOrders,
  trackStaticOrderByCode,
  trackStaticOrdersByPhone,
  getMyStaticOrderHistory,
  updateStaticOrderByDelivery,
} from "../controllers/StaticOrderController";
import { authenticate, authorize, optionalAuthenticate } from "../middleware/auth";

const router = express.Router();

const phoneTrackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many lookup attempts — please wait a few minutes." },
});

// Transport ceiling only. The controller enforces the real caps
// (audio ≤1.2MB; photos are downscaled by Cloudinary + compressed by the
// client before upload) and nothing but a Cloudinary URL is saved to Mongo.
const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8_000_000 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith("image/") ||
      file.mimetype.startsWith("audio/") ||
      file.mimetype === "video/webm" ||
      file.mimetype === "application/octet-stream";
    if (ok) cb(null, true);
    else cb(new Error("Only photo or voice files are allowed"));
  },
});

const handleMulterError = (err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError || err?.message?.includes("photo or voice")) {
    return res.status(400).json({ message: err.message });
  }
  next(err);
};

router.post("/", optionalAuthenticate, StaticOrderController.createStaticOrder);
router.post(
  "/media",
  optionalAuthenticate,
  mediaUpload.single("file"),
  handleMulterError,
  StaticOrderController.uploadStaticMedia
);

router.get("/admin-static-orders", authenticate, authorize("superadmin"), StaticOrderController.getAllStaticOrders);

router.get("/admin-static-orders/:orderId", authenticate, authorize("superadmin"), StaticOrderController.getStaticOrder);

router.patch("/admin-static-orders/:orderId", authenticate, authorize("superadmin"), StaticOrderController.updateStaticOrder);

router.patch("/admin-static-orders/:orderId/reassign", authenticate, authorize("superadmin"), StaticOrderController.reassignStaticOrder);

router.post(
  "/admin-static-orders/:orderId/quote",
  authenticate,
  authorize("superadmin"),
  StaticOrderController.quoteStaticOrder
);

router.post("/:orderId/respond-quote", optionalAuthenticate, StaticOrderController.respondStaticQuote);

router.get("/delivery-static-orders", authenticate, authorize("delivery", "superadmin"), getMyStaticOrders);
router.patch("/delivery-static-orders/:orderId", authenticate, authorize("delivery", "superadmin"), updateStaticOrderByDelivery);

router.get("/track", trackStaticOrderByCode);
router.get("/track-by-phone", phoneTrackLimiter, trackStaticOrdersByPhone);

router.get("/mine", authenticate, getMyStaticOrderHistory);

export default router;
