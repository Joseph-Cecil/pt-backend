import { Router } from "express";
import {
  createGasOrder,
  createProduct,
  createWellnessOrder,
  getAdminAnalytics,
  getProducts,
  getServiceOrderSummary,
  getTrackingInfo,
  listServiceOrders,
  updateServiceOrderStatus,
  getWellnessOrderContents,
} from "../controllers/ServiceOrderController";
import { authenticate, authorize, optionalAuthenticate } from "../middleware/auth";
import { quoteStaticOrder } from "../controllers/StaticOrderController";

const router = Router();

router.post("/gas-order", optionalAuthenticate, createGasOrder);
router.post("/wellness-order", optionalAuthenticate, createWellnessOrder);
router.get("/products", getProducts);
router.post("/products", authenticate, authorize("superadmin"), createProduct);
router.get("/tracking/:orderId", getTrackingInfo);
router.get("/admin/analytics", authenticate, authorize("superadmin"), getAdminAnalytics);

// Admin fulfilment for gas and wellness orders
router.get("/admin/service-orders/summary", authenticate, authorize("superadmin"), getServiceOrderSummary);
router.get("/admin/service-orders/:type", authenticate, authorize("superadmin"), listServiceOrders);
router.patch("/admin/service-orders/:type/:orderId", authenticate, authorize("superadmin"), updateServiceOrderStatus);
router.get("/admin/wellness-orders/:id/contents", authenticate, authorize("superadmin"), getWellnessOrderContents);
router.post("/admin/static-orders/:id/quote", authenticate, authorize("superadmin"), quoteStaticOrder);

export default router;

