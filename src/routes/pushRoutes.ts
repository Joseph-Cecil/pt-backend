import express from "express";
import PushController from "../controllers/PushController";
import { authenticate } from "../middleware/auth";

const router = express.Router();

router.post("/subscribe", authenticate, PushController.saveSubscription);
router.delete("/unsubscribe", authenticate, PushController.removeSubscription);
router.get("/status", authenticate, PushController.getSubscriptionStatus);

export default router;

