import express from "express";
import AdminController, {
  getSettings,
  updateSettings,
  listPayouts,
  togglePayoutPaid,
  getAnalytics,
  getOverview,
  getFinance,
  listShopPayoutsAdmin,
  toggleShopPayoutPaid,
  approveMondayPayouts,
  getProductsQa,
  getRiderApplications,
  patchRiderOnboardingStatus,
} from "../controllers/AdminController";
import { authenticate, authorize } from "../middleware/auth";
import {
  listWhatsAppOutbound,
  retryWhatsAppOutbound,
  flushWhatsAppQueue,
} from "../controllers/WhatsAppAdminController";

const router = express.Router();

router.get("/orders", authenticate, authorize("superadmin"), AdminController.getAllOrders);
router.get("/orders/:orderId", authenticate, authorize("superadmin"), AdminController.getOrder);
router.patch("/orders/:orderId/status", authenticate, authorize("superadmin"), AdminController.adminUpdateOrderStatus);

router.patch("/restaurants/:restaurantId/verify", authenticate, authorize("superadmin"), AdminController.verifyRestaurant);
router.patch("/restaurants/:restaurantId/disable", authenticate, authorize("superadmin"), AdminController.disableRestaurant);
router.post("/restaurants/disable-all", authenticate, authorize("superadmin"), AdminController.disableAllRestaurants);

router.get("/settings", authenticate, authorize("superadmin"), getSettings);
router.patch("/settings", authenticate, authorize("superadmin"), updateSettings);
router.get("/analytics", authenticate, authorize("superadmin"), getAnalytics);
router.get("/overview", authenticate, authorize("superadmin"), getOverview);
router.get("/finance", authenticate, authorize("superadmin"), getFinance);
router.get("/products-qa", authenticate, authorize("superadmin"), getProductsQa);
router.get("/rider-applications", authenticate, authorize("superadmin"), getRiderApplications);
router.patch(
  "/riders/:userId/onboarding",
  authenticate,
  authorize("superadmin"),
  patchRiderOnboardingStatus
);

router.get("/payouts", authenticate, authorize("superadmin"), listPayouts);
router.patch("/payouts/:payoutId/toggle-paid", authenticate, authorize("superadmin"), togglePayoutPaid);
router.get("/shop-payouts", authenticate, authorize("superadmin"), listShopPayoutsAdmin);
router.patch(
  "/shop-payouts/:payoutId/toggle-paid",
  authenticate,
  authorize("superadmin"),
  toggleShopPayoutPaid
);
router.post("/payouts/approve-monday", authenticate, authorize("superadmin"), approveMondayPayouts);

router.get("/whatsapp/outbound", authenticate, authorize("superadmin"), listWhatsAppOutbound);
router.post(
  "/whatsapp/outbound/:id/retry",
  authenticate,
  authorize("superadmin"),
  retryWhatsAppOutbound
);
router.post("/whatsapp/flush", authenticate, authorize("superadmin"), flushWhatsAppQueue);

export default router;
