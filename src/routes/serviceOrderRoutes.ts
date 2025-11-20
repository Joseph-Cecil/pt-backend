import { Router } from "express";
import {
  createGasOrder,
  createProduct,
  createWellnessOrder,
  getAdminAnalytics,
  getProducts,
  getTrackingInfo,
} from "../controllers/ServiceOrderController";

const router = Router();

router.post("/gas-order", createGasOrder);
router.post("/wellness-order", createWellnessOrder);
router.get("/products", getProducts);
router.post("/products", createProduct);
router.get("/tracking/:orderId", getTrackingInfo);
router.get("/admin/analytics", getAdminAnalytics);

export default router;

