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
    fcmToken: {
        type: String,
        default: null
      },
      notificationsEnabled: {
        type: Boolean,
        default: false
      },
});

const User = mongoose.model("User", userSchema);
export default User;