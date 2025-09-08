import express from "express";
import { authenticate } from "../middleware/auth";
import MobileMoneyController from "../controllers/MobileMoneyController";

const router = express.Router();

// customer
router.post("/create", authenticate, MobileMoneyController.createRequest);
router.get("/mine", authenticate, MobileMoneyController.listMine);
router.get("/track/:phone", MobileMoneyController.trackByPhone);

// delivery
router.get("/assigned", authenticate, MobileMoneyController.listAssignedToMe);

// admin
router.get("/all", authenticate, MobileMoneyController.listAll);
router.post("/reassign", authenticate, MobileMoneyController.reassign);
router.post("/status", authenticate, MobileMoneyController.updateStatus);

export default router;


