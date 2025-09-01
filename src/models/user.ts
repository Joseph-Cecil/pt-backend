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
        enum: ["customer", "shop_owner", "delivery", "superadmin"],
        default: "customer",
        index: true
    },
    pushSubscription: {
        endpoint: { type: String },
        keys: {
            p256dh: { type: String },
            auth: { type: String }
        }
    }
});

const User = mongoose.model("User", userSchema);
export default User;