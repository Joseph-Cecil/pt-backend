import { Router } from "express";
import {
  createAdvert,
  deleteAdvert,
  getAdminBannerConfig,
  getBannerConfig,
  toggleBanner,
} from "../controllers/bannerController";
import { authenticate, authorize } from "../middleware/auth";

const router = Router();

router.get("/config/banner", getBannerConfig);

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
  createAdvert
);

router.delete(
  "/admin/banner/:id",
  authenticate,
  authorize("superadmin"),
  deleteAdvert
);

export default router;

