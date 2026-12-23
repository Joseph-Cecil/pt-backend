import express from "express";
import rateLimit from "express-rate-limit";
import { getBannerPromo, validatePromo } from "../controllers/PromoController";

const router = express.Router();

// Stops brute-forcing short codes.
const validateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many promo attempts — please wait a few minutes." },
});

router.get("/validate", validateLimiter, validatePromo);
router.get("/banner", getBannerPromo);

export default router;
