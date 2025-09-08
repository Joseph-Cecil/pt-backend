import express from "express";
import AdminController, { getSettings, updateSettings, listPayouts, togglePayoutPaid, getAnalytics } from "../controllers/AdminController";
import { authenticate, authorize } from "../middleware/auth";

const router = express.Router();

router.get("/orders", authenticate, authorize("superadmin"), AdminController.getAllOrders);

router.get("/orders/:orderId", authenticate, authorize("superadmin"), AdminController.getOrder);

router.patch("/orders/:orderId/status", authenticate, authorize("superadmin"), AdminController.adminUpdateOrderStatus);

router.patch("/restaurants/:restaurantId/verify", authenticate, authorize("superadmin"), AdminController.verifyRestaurant);
router.patch("/restaurants/:restaurantId/disable", authenticate, authorize("superadmin"), AdminController.disableRestaurant);
router.post("/restaurants/disable-all", authenticate, authorize("superadmin"), AdminController.disableAllRestaurants);

// Settings routes
router.get("/settings", authenticate, authorize("superadmin"), getSettings); 
router.patch("/settings", authenticate, authorize("superadmin"), updateSettings);
router.get("/analytics", authenticate, authorize("superadmin"), getAnalytics);

// Payouts
router.get("/payouts", authenticate, authorize("superadmin"), listPayouts);
router.patch("/payouts/:payoutId/toggle-paid", authenticate, authorize("superadmin"), togglePayoutPaid);

export default router