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
  toggleShopFeePaid,
  toggleBinFeePaid,
  toggleHandlerPayPaid,
  chargeShopFeesWeek,
} from "../controllers/AdminController";
import { authenticate, authorize } from "../middleware/auth";
import {
  listWhatsAppOutbound,
  retryWhatsAppOutbound,
  flushWhatsAppQueue,
} from "../controllers/WhatsAppAdminController";
import {
  listAdminReviews,
  moderateAdminReview,
  deleteAdminReview,
} from "../controllers/ReviewController";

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
router.patch("/shop-fees/:id/toggle-paid", authenticate, authorize("superadmin"), toggleShopFeePaid);
router.post("/shop-fees/charge-week", authenticate, authorize("superadmin"), chargeShopFeesWeek);
router.patch("/bin-fees/:id/toggle-paid", authenticate, authorize("superadmin"), toggleBinFeePaid);
router.patch(
  "/handler-payouts/:id/toggle-paid",
  authenticate,
  authorize("superadmin"),
  toggleHandlerPayPaid
);

router.get("/whatsapp/outbound", authenticate, authorize("superadmin"), listWhatsAppOutbound);
router.post(
  "/whatsapp/outbound/:id/retry",
  authenticate,
  authorize("superadmin"),
  retryWhatsAppOutbound
);
router.post("/whatsapp/flush", authenticate, authorize("superadmin"), flushWhatsAppQueue);

router.get("/reviews", authenticate, authorize("superadmin"), listAdminReviews);
router.patch("/reviews/:reviewId", authenticate, authorize("superadmin"), moderateAdminReview);
router.delete("/reviews/:reviewId", authenticate, authorize("superadmin"), deleteAdminReview);

export default router;
