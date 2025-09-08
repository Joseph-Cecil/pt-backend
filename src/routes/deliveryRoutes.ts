import express from "express";
import DeliveryController, { getMyWeeklyPayout } from "../controllers/DeliveryController";
import OrderController from "../controllers/OrderController";
import { authenticate, authorize } from "../middleware/auth";

const router = express.Router();

router.get("/orders", authenticate, authorize("delivery", "superadmin"), DeliveryController.getMyAssignedOrders);
router.post("/orders/:orderId/assign", authenticate, authorize("delivery", "superadmin"), DeliveryController.assignOrderToSelf);
router.patch("/orders/:orderId/status", authenticate, authorize("delivery", "superadmin"), OrderController.updateOrderStatusByDelivery);
router.patch("/orders/:orderId/reassign", authenticate, authorize("superadmin"), DeliveryController.reassignOrder);
router.get("/personnel", authenticate, authorize("superadmin"), DeliveryController.listDeliveryPersonnel);
router.get("/payout/weekly", authenticate, authorize("delivery", "superadmin"), getMyWeeklyPayout);

export default router;

