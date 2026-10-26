import express from "express";
import DeliveryController from "../controllers/DeliveryController";
import OrderController from "../controllers/OrderController";
import * as RemittanceController from "../controllers/RemittanceController";
import { authenticate, authorize } from "../middleware/auth";

const router = express.Router();

router.get("/me", authenticate, authorize("delivery", "superadmin"), DeliveryController.getRiderMe);
router.patch("/online", authenticate, authorize("delivery", "superadmin"), DeliveryController.setOnline);
router.patch("/onboarding", authenticate, authorize("delivery", "superadmin"), DeliveryController.updateOnboarding);
router.get("/today", authenticate, authorize("delivery", "superadmin"), DeliveryController.getTodayEarnings);
router.get("/inbox", authenticate, authorize("delivery", "superadmin"), DeliveryController.getInbox);
router.get("/available", authenticate, authorize("delivery", "superadmin"), DeliveryController.getAvailableJobs);

router.get("/orders", authenticate, authorize("delivery", "superadmin"), DeliveryController.getMyAssignedOrders);
router.post("/orders/:orderId/assign", authenticate, authorize("delivery", "superadmin"), DeliveryController.assignOrderToSelf);
router.patch("/orders/:orderId/status", authenticate, authorize("delivery", "superadmin"), OrderController.updateOrderStatusByDelivery);
router.patch("/orders/:orderId/reassign", authenticate, authorize("superadmin"), DeliveryController.reassignOrder);

router.post(
  "/service/:type/:orderId/claim",
  authenticate,
  authorize("delivery", "superadmin"),
  DeliveryController.claimServiceOrder
);
router.patch(
  "/service/:type/:orderId/status",
  authenticate,
  authorize("delivery", "superadmin"),
  DeliveryController.updateServiceOrderAsRider
);

router.get("/personnel", authenticate, authorize("superadmin"), DeliveryController.listDeliveryPersonnel);
router.get("/payout/weekly", authenticate, authorize("delivery", "superadmin"), DeliveryController.getMyWeeklyPayout);
router.get("/payout/history", authenticate, authorize("delivery", "superadmin"), DeliveryController.getMyPayoutHistory);

router.get("/remittance", authenticate, authorize("delivery"), RemittanceController.getMyRemittance);
router.post("/remittance", authenticate, authorize("delivery"), RemittanceController.submitMyRemittance);

export default router;
