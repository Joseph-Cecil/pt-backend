import express from "express";
import PushController from "../controllers/PushController";
import { authenticate } from "../middleware/auth";

const router = express.Router();

router.get("/vapid-key", PushController.getVapidKey);
router.post("/subscribe", authenticate, PushController.saveSubscription);
router.delete("/unsubscribe", authenticate, PushController.removeSubscription);
router.get("/status", authenticate, PushController.getSubscriptionStatus);
router.post("/test", authenticate, PushController.sendTestNotification);

export default router;

