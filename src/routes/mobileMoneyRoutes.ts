import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import MobileMoneyController from "../controllers/MobileMoneyController";
import { validateBody, mobileMoneyCreateSchema, mobileMoneyStatusSchema } from "../middleware/validation";

const router = express.Router();

router.get("/quote", MobileMoneyController.quoteFee);
router.get("/track-code/:trackingId", MobileMoneyController.trackByCode);

router.post("/create", authenticate, authorize("customer"), validateBody(mobileMoneyCreateSchema), MobileMoneyController.createRequest);
router.get("/mine", authenticate, MobileMoneyController.listMine);
router.get("/track/:phone", authenticate, MobileMoneyController.trackByPhone);

router.get("/assigned", authenticate, authorize("delivery", "superadmin"), MobileMoneyController.listAssignedToMe);
router.post("/status", authenticate, authorize("delivery", "superadmin"), validateBody(mobileMoneyStatusSchema), MobileMoneyController.updateStatus);

router.get("/all", authenticate, authorize("superadmin"), MobileMoneyController.listAll);
router.post("/reassign", authenticate, authorize("superadmin"), MobileMoneyController.reassign);
router.get("/floats", authenticate, authorize("superadmin"), MobileMoneyController.listAgentFloats);
router.post("/floats/:agentId/topup", authenticate, authorize("superadmin"), MobileMoneyController.topUpAgentFloat);

export default router;


