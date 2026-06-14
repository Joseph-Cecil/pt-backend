import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import OrderController from "../controllers/OrderController";
import { validateBody, rateOrderSchema } from "../middleware/validation";

const router = express.Router();

router.get("/", authenticate, authorize("customer", "delivery", "shop_owner", "superadmin"), OrderController.getMyorders);

router.post(
  "/checkout/create-checkout-session",
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  OrderController.createCheckoutSession
);

router.patch(
  "/:orderId/status/shop",
  authenticate,
  authorize("shop_owner", "superadmin"),
  OrderController.updateOrderStatusByShop
);

router.post(
  "/:orderId/rate",
  authenticate,
  authorize("customer"),
  validateBody(rateOrderSchema),
  OrderController.rateOrder
);

export default router;