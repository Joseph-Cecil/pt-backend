import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    email: {
        type: String,  
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
    },
    name: {
        type: String
    },
    phoneNumber: {
        type: String
    },
    areaName: {
        type: String
    },
    streetName: {
        type: String
    },
    houseNumber : {
        type: String
    },
    passwordHash: {
        type: String,
        required: true,
        select: false
    },
    role: {
        type: String,
        enum: ["customer", "shop_owner", "delivery", "handler", "superadmin"],
        default: "customer",
        index: true
    },
    handlerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: false
    },
    fcmToken: {
        type: String,
        required: false
    },
    // Keep pushSubscription for backward compatibility during migration
    pushSubscription: {
        endpoint: { type: String },
        keys: {
            p256dh: { type: String },
            auth: { type: String }
        }
    }
}, {
    timestamps: true
});

const User = mongoose.model("User", userSchema);
export default User;