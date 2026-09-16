import mongoose, { Schema, Document } from "mongoose";

export interface UserSettingsDocument extends Document {
    user: mongoose.Types.ObjectId;
    notifications: {
        orders: boolean;
        delivery: boolean;
        promotions: boolean;
        email: boolean;
        mobile_money: boolean;
        gas: boolean;
        wellness: boolean;
    };
    tutorials: {
        autoStart: boolean;
        completedTutorials: string[];
    };
    theme: "light" | "dark" | "auto";
    language: string;
    channels: {
        whatsappOrderUpdates: boolean;
        push: boolean;
        whatsappVendorOffers: boolean;
        sms: boolean;
    };
    dataSaver: boolean;
    hideWellnessOrders: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const userSettingsSchema = new Schema<UserSettingsDocument>(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },
        notifications: {
            orders: { type: Boolean, default: true },
            delivery: { type: Boolean, default: true },
            promotions: { type: Boolean, default: false },
            email: { type: Boolean, default: true },
            mobile_money: { type: Boolean, default: true },
            gas: { type: Boolean, default: true },
            wellness: { type: Boolean, default: true },
        },
        tutorials: {
            autoStart: { type: Boolean, default: true },
            completedTutorials: { type: [String], default: [] },
        },
        theme: {
            type: String,
            enum: ["light", "dark", "auto"],
            default: "auto",
        },
        language: {
            type: String,
            default: "en",
        },
        channels: {
            whatsappOrderUpdates: { type: Boolean, default: true },
            push: { type: Boolean, default: true },
            whatsappVendorOffers: { type: Boolean, default: false },
            sms: { type: Boolean, default: false },
        },
        dataSaver: { type: Boolean, default: false },
        hideWellnessOrders: { type: Boolean, default: false },
    },
    {
        timestamps: true,
    }
);

const UserSettings =
    mongoose.models.UserSettings ||
    mongoose.model<UserSettingsDocument>("UserSettings", userSettingsSchema);

export default UserSettings;
