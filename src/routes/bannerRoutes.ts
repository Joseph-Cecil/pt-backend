import { Router } from "express";
import multer from "multer";
import {
  createAdvert,
  deleteAdvert,
  getAdminBannerConfig,
  getBannerConfig,
  getDeliveryConfig,
  getFestiveThemes,
  toggleBanner,
  updateAdvert, // Add this if you implemented the update function
} from "../controllers/bannerController";
import { authenticate, authorize } from "../middleware/auth";

const router = Router();

// Multer configuration for image uploads
const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB max file size
  },
  fileFilter: (req, file, cb) => {
    // Only accept image files
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

// Public route - get active banners
router.get("/config/banner", getBannerConfig);
router.get("/config/festive-themes", getFestiveThemes);
router.get("/config/delivery", getDeliveryConfig);

// Admin routes
router.get(
  "/admin/banner",
  authenticate,
  authorize("superadmin"),
  getAdminBannerConfig
);

router.post(
  "/admin/banner/toggle",
  authenticate,
  authorize("superadmin"),
  toggleBanner
);

router.post(
  "/admin/banner",
  authenticate,
  authorize("superadmin"),
  upload.single("imageFile"), // ← Add multer middleware here
  createAdvert
);

router.put(
  "/admin/banner/:id",
  authenticate,
  authorize("superadmin"),
  upload.single("imageFile"), // ← Optional: for updating adverts
  updateAdvert
);

router.delete(
  "/admin/banner/:id",
  authenticate,
  authorize("superadmin"),
  deleteAdvert
);

export default router;