import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate, authorize, optionalAuthenticate } from "../middleware/auth";
import {
  blastAudience,
  bookAd,
  dispatchBlast,
  getSlots,
  listAdminAds,
  listMyAds,
  patchAdminAd,
  payAd,
  recordClick,
  recordImpression,
  serveAd,
} from "../controllers/AdsController";

const router = Router();

const isProd = process.env.NODE_ENV === "production";
const adEventLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isProd ? 60 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many advert events, try again shortly." },
});

router.get("/ads/slots", getSlots);
router.get("/ads/serve", optionalAuthenticate, serveAd);
router.post("/ads/:id/impression", adEventLimiter, recordImpression);
router.post("/ads/:id/click", adEventLimiter, recordClick);
router.post("/ads/:id/pay", authenticate, authorize("shop_owner", "superadmin"), payAd);

router.get("/my/ads", authenticate, authorize("shop_owner", "superadmin"), listMyAds);
router.post("/my/ads", authenticate, authorize("shop_owner", "superadmin"), bookAd);

router.get("/admin/ads", authenticate, authorize("superadmin"), listAdminAds);
router.patch("/admin/ads/:id", authenticate, authorize("superadmin"), patchAdminAd);
router.get(
  "/admin/ads/:id/audience",
  authenticate,
  authorize("superadmin"),
  blastAudience
);
router.post(
  "/admin/ads/:id/blast",
  authenticate,
  authorize("superadmin"),
  dispatchBlast
);

export default router;
