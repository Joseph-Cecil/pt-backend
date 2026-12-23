import mongoose from "mongoose";

export const STAFF_ROLES = ["shop_owner", "delivery", "handler", "superadmin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const isStaffRole = (role: unknown): role is StaffRole =>
  typeof role === "string" && (STAFF_ROLES as readonly string[]).includes(role);

const userSchema = new mongoose.Schema({
    email: {
        type: String,
        required: false,
        unique: true,
        sparse: true,
        lowercase: true,
        trim: true,
    },
    name: {
        type: String
    },
    phoneNumber: {
        type: String
    },
    whatsappNumber: {
        type: String,
        unique: true,
        sparse: true,
        index: true,
        default: undefined,
    },
    phoneVerifiedAt: {
        type: Date,
        default: null,
    },
    authMethod: {
        type: String,
        enum: ["password", "whatsapp_otp"],
        default: "password",
        index: true,
    },
    areaName: {
        type: String
    },
    homeAreaId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Area",
        default: null,
        index: true,
    },
    clusterId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Cluster",
        default: null,
        index: true,
    },
    completedOrdersCount: {
        type: Number,
        default: 0,
        min: 0,
    },
    freeDeliveryCredits: {
        type: Number,
        default: 0,
        min: 0,
    },
    referralFirstOrderDiscountUsed: {
        type: Boolean,
        default: false,
    },
    referralCode: {
        type: String,
        unique: true,
        sparse: true,
        index: true,
    },
    referredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
    },
    streetName: {
        type: String
    },
    houseNumber : {
        type: String
    },
    passwordHash: {
        type: String,
        required: false,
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
    // The handler this delivery rider reports to. Only set on role: "delivery".
    // Mongoose strips unknown fields on write, so while this was missing from
    // the schema every handler->rider link was silently discarded and the
    // whole handler feature returned empty results.
    // Password reset. Only the SHA-256 of the token is stored, so a database
    // read cannot be turned into an account takeover — the raw token exists
    // only in the email we send.
    resetPasswordTokenHash: {
        type: String,
        default: null,
        select: false,
        index: true,
    },
    resetPasswordExpires: {
        type: Date,
        default: null,
        select: false,
    },
    handlerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
        index: true,
    },
    /** Rider presence — only meaningful for role: delivery. */
    isOnline: {
        type: Boolean,
        default: false,
        index: true,
    },
    /** Trained for bin / garbage runs — never assign bins to untrained food riders. */
    isBinCollector: {
        type: Boolean,
        default: false,
        index: true,
    },
    onboardingStatus: {
        type: String,
        enum: ["applied", "documents_pending", "approved", "active", "suspended", ""],
        default: "",
    },
    zone: {
        type: String,
        default: "",
    },
    documents: {
        ghanaCard: {
            url: { type: String, default: "" },
            verifiedAt: { type: Date, default: null },
        },
        licence: {
            url: { type: String, default: "" },
            verifiedAt: { type: Date, default: null },
        },
        photoWithBike: {
            url: { type: String, default: "" },
            verifiedAt: { type: Date, default: null },
        },
    },
    guarantor: {
        name: { type: String, default: "" },
        phone: { type: String, default: "" },
        relationship: { type: String, default: "" },
    },
    firstWeekGuarantee: {
        hoursWorked: { type: Number, default: 0 },
        earnedGhs: { type: Number, default: 0 },
        topUpGhs: { type: Number, default: 0 },
    },
}, {
    // Handler queries select("createdAt") — without this it was always undefined
    timestamps: true,
});

userSchema.pre("save", function (next) {
  if (isStaffRole(this.role)) {
    this.authMethod = "password";
    if (this.isNew && !this.passwordHash) {
      return next(new Error("Staff accounts require a password"));
    }
    if (this.isModified("passwordHash") && !this.passwordHash) {
      return next(new Error("Staff accounts require a password"));
    }
  } else if (this.isNew && !this.authMethod) {
    this.authMethod = this.passwordHash ? "password" : "whatsapp_otp";
  }
  next();
});

const User = mongoose.model("User", userSchema);
export default User;
