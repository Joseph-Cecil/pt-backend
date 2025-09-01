import express from "express";
import StaticOrderController, { getMyStaticOrders, trackStaticOrdersByPhone, updateStaticOrderByDelivery } from "../controllers/StaticOrderController";
import { authenticate, authorize } from "../middleware/auth";

const router = express.Router();

router.post("/", StaticOrderController.createStaticOrder);

router.get("/admin-static-orders", authenticate, authorize("superadmin"), StaticOrderController.getAllStaticOrders);

router.get("/admin-static-orders/:orderId", authenticate, authorize("superadmin"), StaticOrderController.getStaticOrder);

router.patch("/admin-static-orders/:orderId", authenticate, authorize("superadmin"), StaticOrderController.updateStaticOrder);

// Superadmin: re-assign static order to a different delivery personnel
router.patch("/admin-static-orders/:orderId/reassign", authenticate, authorize("superadmin"), StaticOrderController.reassignStaticOrder);

// Delivery routes for static orders
router.get("/delivery-static-orders", authenticate, authorize("delivery", "superadmin"), getMyStaticOrders);
router.patch("/delivery-static-orders/:orderId", authenticate, authorize("delivery", "superadmin"), updateStaticOrderByDelivery);

// Public tracking by phone number
router.get("/track", trackStaticOrdersByPhone);

export default router;
