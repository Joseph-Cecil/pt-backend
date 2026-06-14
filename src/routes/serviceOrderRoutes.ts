import { Router } from "express";
import {
  createGasOrder,
  createProduct,
  createWellnessOrder,
  getAdminAnalytics,
  getProducts,
  getTrackingInfo,
} from "../controllers/ServiceOrderController";
import { authenticate, authorize } from "../middleware/auth";

const router = Router();

router.post("/gas-order", createGasOrder);
router.post("/wellness-order", createWellnessOrder);
router.get("/products", getProducts);
router.post("/products", authenticate, authorize("superadmin"), createProduct);
router.get("/tracking/:orderId", getTrackingInfo);
router.get("/admin/analytics", authenticate, authorize("superadmin"), getAdminAnalytics);

export default router;

