import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import ShopPayoutController from "../controllers/ShopPayoutController";

const router = express.Router();

router.get(
  "/",
  authenticate,
  authorize("shop_owner", "superadmin"),
  ShopPayoutController.listMine
);

router.post(
  "/refresh",
  authenticate,
  authorize("shop_owner", "superadmin"),
  ShopPayoutController.refreshCurrent
);

export default router;
