import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import * as HandlerController from "../controllers/HandlerController";

const router = express.Router();

// Handler routes (for handlers)
router.get("/my-delivery-personnel", authenticate, authorize("handler"), HandlerController.getMyDeliveryPersonnel);
router.get("/analytics", authenticate, authorize("handler"), HandlerController.getHandlerAnalytics);
router.post("/create-delivery-personnel", authenticate, authorize("handler"), HandlerController.createDeliveryPersonnel);

// Super admin routes for handler management
router.get("/all", authenticate, authorize("superadmin"), HandlerController.getAllHandlers);
router.post("/create", authenticate, authorize("superadmin"), HandlerController.createHandler);
router.get("/:handlerId/delivery-personnel", authenticate, authorize("superadmin"), HandlerController.getHandlerDeliveryPersonnel);

export default router;
