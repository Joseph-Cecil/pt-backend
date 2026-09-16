import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import * as HandlerController from "../controllers/HandlerController";
import { validateBody, createStaffSchema } from "../middleware/validation";

const router = express.Router();

// Handler routes (for handlers)
router.get("/my-delivery-personnel", authenticate, authorize("handler"), HandlerController.getMyDeliveryPersonnel);
router.get("/analytics", authenticate, authorize("handler"), HandlerController.getHandlerAnalytics);
router.get("/ops", authenticate, authorize("handler", "superadmin"), HandlerController.getOpsBoard);
router.post("/assign-job", authenticate, authorize("handler", "superadmin"), HandlerController.assignJob);
router.post("/create-delivery-personnel", authenticate, authorize("handler"), validateBody(createStaffSchema), HandlerController.createDeliveryPersonnel);

// Super admin routes for handler management
router.get("/all", authenticate, authorize("superadmin"), HandlerController.getAllHandlers);
router.post("/create", authenticate, authorize("superadmin"), validateBody(createStaffSchema), HandlerController.createHandler);
router.get("/unassigned-personnel", authenticate, authorize("superadmin"), HandlerController.getUnassignedPersonnel);
router.patch("/personnel/:personnelId/handler", authenticate, authorize("superadmin"), HandlerController.assignPersonnelToHandler);

// Dynamic segment last, so it can't swallow the routes above
router.get("/:handlerId/delivery-personnel", authenticate, authorize("superadmin"), HandlerController.getHandlerDeliveryPersonnel);

export default router;
