import { Request, Response } from "express";
import Notification from "../models/Notification";
import mongoose from "mongoose";

// Get user notifications with pagination and filtering
export const getUserNotifications = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 20;
        const type = req.query.type as string;
        const isRead = req.query.isRead as string;

        // Build query
        const query: any = { user: userId };

        if (type) {
            query.type = type;
        }

        if (isRead !== undefined) {
            query.isRead = isRead === "true";
        }

        // Get total count
        const total = await Notification.countDocuments(query);

        // Get notifications
        const notifications = await Notification.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        // Get unread count
        const unreadCount = await Notification.countDocuments({
            user: userId,
            isRead: false,
        });

        return res.json({
            notifications,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
            unreadCount,
        });
    } catch (err) {
        console.error("❌ Error fetching notifications:", err);
        return res.status(500).json({ message: "Failed to fetch notifications" });
    }
};

// Mark notification as read
export const markAsRead = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid notification ID" });
        }

        const notification = await Notification.findOne({
            _id: id,
            user: userId,
        });

        if (!notification) {
            return res.status(404).json({ message: "Notification not found" });
        }

        notification.isRead = true;
        notification.readAt = new Date();
        await notification.save();

        return res.json({
            success: true,
            message: "Notification marked as read",
            notification,
        });
    } catch (err) {
        console.error("❌ Error marking notification as read:", err);
        return res.status(500).json({ message: "Failed to update notification" });
    }
};

// Mark notification as unread
export const markAsUnread = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid notification ID" });
        }

        const notification = await Notification.findOne({
            _id: id,
            user: userId,
        });

        if (!notification) {
            return res.status(404).json({ message: "Notification not found" });
        }

        notification.isRead = false;
        notification.readAt = undefined;
        await notification.save();

        return res.json({
            success: true,
            message: "Notification marked as unread",
            notification,
        });
    } catch (err) {
        console.error("❌ Error marking notification as unread:", err);
        return res.status(500).json({ message: "Failed to update notification" });
    }
};

// Delete notification
export const deleteNotification = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid notification ID" });
        }

        const result = await Notification.deleteOne({
            _id: id,
            user: userId,
        });

        if (result.deletedCount === 0) {
            return res.status(404).json({ message: "Notification not found" });
        }

        return res.json({
            success: true,
            message: "Notification deleted",
        });
    } catch (err) {
        console.error("❌ Error deleting notification:", err);
        return res.status(500).json({ message: "Failed to delete notification" });
    }
};

// Mark all notifications as read
export const markAllAsRead = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;

        const result = await Notification.updateMany(
            { user: userId, isRead: false },
            { isRead: true, readAt: new Date() }
        );

        return res.json({
            success: true,
            message: "All notifications marked as read",
            updatedCount: result.modifiedCount,
        });
    } catch (err) {
        console.error("❌ Error marking all as read:", err);
        return res.status(500).json({ message: "Failed to update notifications" });
    }
};

// Delete all notifications
export const deleteAllNotifications = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;

        const result = await Notification.deleteMany({ user: userId });

        return res.json({
            success: true,
            message: "All notifications deleted",
            deletedCount: result.deletedCount,
        });
    } catch (err) {
        console.error("❌ Error deleting all notifications:", err);
        return res.status(500).json({ message: "Failed to delete notifications" });
    }
};

// Get unread count
export const getUnreadCount = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;

        const count = await Notification.countDocuments({
            user: userId,
            isRead: false,
        });

        return res.json({ count });
    } catch (err) {
        console.error("❌ Error getting unread count:", err);
        return res.status(500).json({ message: "Failed to get unread count" });
    }
};

export default {
    getUserNotifications,
    markAsRead,
    markAsUnread,
    deleteNotification,
    markAllAsRead,
    deleteAllNotifications,
    getUnreadCount,
};
