import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import MobileMoneyController from "../controllers/MobileMoneyController";
import { validateBody, mobileMoneyCreateSchema, mobileMoneyStatusSchema } from "../middleware/validation";

const router = express.Router();

// customer
router.post("/create", authenticate, authorize("customer"), validateBody(mobileMoneyCreateSchema), MobileMoneyController.createRequest);
router.get("/mine", authenticate, MobileMoneyController.listMine);
router.get("/track/:phone", MobileMoneyController.trackByPhone);

// delivery
router.get("/assigned", authenticate, authorize("delivery", "superadmin"), MobileMoneyController.listAssignedToMe);
router.post("/status", authenticate, authorize("delivery", "superadmin"), validateBody(mobileMoneyStatusSchema), MobileMoneyController.updateStatus);

// admin only
router.get("/all", authenticate, authorize("superadmin"), MobileMoneyController.listAll);
router.post("/reassign", authenticate, authorize("superadmin"), MobileMoneyController.reassign);

export default router;


