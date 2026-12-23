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

router.get(
  "/:orderId/cancellation-quote",
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  OrderController.getCancellationQuote
);

router.post(
  "/:orderId/cancel",
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  OrderController.cancelOrder
);

router.post(
  "/:orderId/rate",
  authenticate,
  authorize("customer", "delivery", "shop_owner", "superadmin"),
  validateBody(rateOrderSchema),
  OrderController.rateOrder
);

export default router;