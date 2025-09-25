import express from "express";
import PushController from "../controllers/PushController";
import { authenticate } from "../middleware/auth";

const router = express.Router();

// FCM endpoints
router.get("/firebase-config", PushController.getFirebaseConfig);
router.post("/fcm-token", authenticate, PushController.saveFCMToken);
router.delete("/fcm-token", authenticate, PushController.removeFCMToken);
router.get("/fcm-status", authenticate, PushController.getFCMTokenStatus);

// Test notification (works with both FCM and legacy)
router.post("/test", authenticate, PushController.sendTestNotification);

export default router;

