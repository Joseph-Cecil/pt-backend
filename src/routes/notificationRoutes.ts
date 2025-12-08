import express from "express";
import {
    getUserNotifications,
    markAsRead,
    markAsUnread,
    deleteNotification,
    markAllAsRead,
    deleteAllNotifications,
    getUnreadCount,
} from "../controllers/NotificationController";
import { authenticate } from "../middleware/auth";

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Get user notifications with pagination and filtering
router.get("/", getUserNotifications);

// Get unread count
router.get("/unread-count", getUnreadCount);

// Mark all as read
router.patch("/mark-all-read", markAllAsRead);

// Delete all notifications
router.delete("/delete-all", deleteAllNotifications);

// Mark specific notification as read
router.patch("/:id/read", markAsRead);

// Mark specific notification as unread
router.patch("/:id/unread", markAsUnread);

// Delete specific notification
router.delete("/:id", deleteNotification);

export default router;
