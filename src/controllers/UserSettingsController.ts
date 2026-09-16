import { Request, Response } from "express";
import UserSettings from "../models/UserSettings";

// Get user settings
export const getUserSettings = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;

        let settings = await UserSettings.findOne({ user: userId });

        // If settings don't exist, create default settings
        if (!settings) {
            settings = new UserSettings({
                user: userId,
                notifications: {
                    orders: true,
                    delivery: true,
                    promotions: false,
                    email: true,
                    mobile_money: true,
                    gas: true,
                    wellness: true,
                },
                tutorials: {
                    autoStart: true,
                    completedTutorials: [],
                },
                theme: "auto",
                language: "en",
            });
            await settings.save();
        }

        return res.json(settings);
    } catch (err) {
        console.error("❌ Error fetching user settings:", err);
        return res.status(500).json({ message: "Failed to fetch settings" });
    }
};

// Update user settings
export const updateUserSettings = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;
        const updates = req.body;

        // Find or create settings
        let settings = await UserSettings.findOne({ user: userId });

        if (!settings) {
            settings = new UserSettings({
                user: userId,
                ...updates,
            });
        } else {
            // Update fields
            if (updates.notifications) {
                settings.notifications = {
                    ...settings.notifications,
                    ...updates.notifications,
                };
            }
            if (updates.tutorials) {
                settings.tutorials = {
                    ...settings.tutorials,
                    ...updates.tutorials,
                };
            }
            if (updates.theme) {
                settings.theme = updates.theme;
            }
            if (updates.language) {
                settings.language = updates.language;
            }
            if (updates.channels) {
                settings.set("channels", {
                    ...(settings.get("channels") || {}),
                    ...updates.channels,
                });
            }
            if (typeof updates.dataSaver === "boolean") {
                settings.set("dataSaver", updates.dataSaver);
            }
            if (typeof updates.hideWellnessOrders === "boolean") {
                settings.set("hideWellnessOrders", updates.hideWellnessOrders);
            }
        }

        await settings.save();

        return res.json({
            success: true,
            message: "Settings updated successfully",
            settings,
        });
    } catch (err) {
        console.error("❌ Error updating user settings:", err);
        return res.status(500).json({ message: "Failed to update settings" });
    }
};

// Reset tutorial progress
export const resetTutorialProgress = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).userId;
        const { tutorialId } = req.body;

        const settings = await UserSettings.findOne({ user: userId });

        if (!settings) {
            return res.status(404).json({ message: "Settings not found" });
        }

        if (tutorialId) {
            // Remove specific tutorial from completed list
            settings.tutorials.completedTutorials =
                settings.tutorials.completedTutorials.filter((id: string) => id !== tutorialId);
        } else {
            // Reset all tutorials
            settings.tutorials.completedTutorials = [];
        }

        await settings.save();

        return res.json({
            success: true,
            message: tutorialId
                ? "Tutorial reset successfully"
                : "All tutorials reset successfully",
            settings,
        });
    } catch (err) {
        console.error("❌ Error resetting tutorial progress:", err);
        return res.status(500).json({ message: "Failed to reset tutorial progress" });
    }
};

export default {
    getUserSettings,
    updateUserSettings,
    resetTutorialProgress,
};
