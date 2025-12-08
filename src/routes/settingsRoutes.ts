import express from "express";
import {
    getUserSettings,
    updateUserSettings,
    resetTutorialProgress,
} from "../controllers/UserSettingsController";
import { authenticate } from "../middleware/auth";

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Get user settings
router.get("/", getUserSettings);

// Update user settings
router.patch("/", updateUserSettings);

// Reset tutorial progress
router.post("/reset-tutorial", resetTutorialProgress);

export default router;
