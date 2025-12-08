import mongoose, { Schema, Document } from "mongoose";

export interface NotificationDocument extends Document {
    user: mongoose.Types.ObjectId;
    title: string;
    body: string;
    type: "order" | "delivery" | "payment" | "system" | "mobile_money" | "gas" | "wellness";
    data?: Record<string, any>;
    isRead: boolean;
    readAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}

const notificationSchema = new Schema<NotificationDocument>(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
        },
        body: {
            type: String,
            required: true,
            trim: true,
        },
        type: {
            type: String,
            enum: ["order", "delivery", "payment", "system", "mobile_money", "gas", "wellness"],
            required: true,
            index: true,
        },
        data: {
            type: Schema.Types.Mixed,
            default: {},
        },
        isRead: {
            type: Boolean,
            default: false,
            index: true,
        },
        readAt: {
            type: Date,
        },
    },
    {
        timestamps: true,
    }
);

// Index for efficient querying
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, isRead: 1 });

const Notification =
    mongoose.models.Notification ||
    mongoose.model<NotificationDocument>("Notification", notificationSchema);

export default Notification;
