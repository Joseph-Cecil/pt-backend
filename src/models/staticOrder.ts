import mongoose from "mongoose";
import { settledAtPlugin } from "./plugins/settledAt";

const staticOrderSchema = new mongoose.Schema({
    staticOrder: {
        type: String,
        required: true
    },
    name: {
        type: String,
        required: true
    },
    phoneNumber: {
        // String, not Number. Ghanaian mobile numbers start with 0, which a
        // numeric field silently strips (0244123456 -> 244123456), and "+233…"
        // becomes NaN. Every other model already stores phones as strings.
        type: String,
        required: true,
        trim: true,
    },
    location: {
        type: String
    },
    deliveryLocation: {
        type: String,
        required: true
    },
    additionalInfo: {
        type: String
    },
    // Media retention: Mongo stores ONLY short Cloudinary URLs + public ids
    // (never file bytes), so this collection stays tiny on the 512MB DB.
    // mediaExpiresAt = created + 3 days; the cleanup job then deletes the
    // Cloudinary assets and clears these refs (order record itself is kept).
    voiceNoteUrl: { type: String, default: null },
    voiceNotePublicId: { type: String, default: null },
    photoUrls: { type: [String], default: [] },
    photoPublicIds: { type: [String], default: [] },
    mediaExpiresAt: { type: Date, default: null, index: true },
    // Claimed at request time; the % is snapshotted so the quote applies it
    // even if the promo is later edited or switched off.
    promoCode: { type: String, default: null },
    promoDiscountPct: { type: Number, default: 0, min: 0, max: 100 },
    quote: {
        goodsEstimateGhs: { type: Number, min: 0 },
        shoppingFeeGhs: { type: Number, min: 0 },
        // Pre-promo fee: rider share is computed on this, so Ago absorbs promos.
        deliveryFeeGhs: { type: Number, min: 0 },
        promoDiscountGhs: { type: Number, min: 0, default: 0 },
        totalGhs: { type: Number, min: 0 },
        quotedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        quotedAt: { type: Date },
        status: {
            type: String,
            enum: ["pending", "sent", "accepted", "declined"],
        },
    },
    actualGoodsGhs: { type: Number, min: 0 },
    receiptPhotoUrl: { type: String, default: null },
    status: {
        type: String,
        enum: ["pending", "seen", "outForDelivery", "paid", "delivered", "cancelled"],
        default: "pending",
    },
    deliveryPersonnel: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // Opaque, unguessable handle for public tracking. Lookups used to be keyed
    // on the phone number, which let anyone walk a range of Ghanaian numbers
    // and read back names and delivery addresses.
    trackingId: { type: String, unique: true, sparse: true, index: true },
    // Set when a signed-in customer places the order, so they can find it again
    // without the code. Anonymous orders leave it null.
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
}, {
    // Payout aggregation matches on updatedAt — without this the $match
    // never hits and static-order earnings silently compute to zero.
    timestamps: true,
});

staticOrderSchema.index({ deliveryPersonnel: 1, status: 1 });
staticOrderSchema.index({ status: 1, createdAt: -1 });
staticOrderSchema.index({ deliveryPersonnel: 1, updatedAt: -1 });

staticOrderSchema.plugin(settledAtPlugin, { statuses: ["paid", "delivered"] });

const StaticOrder = mongoose.model("StaticOrder", staticOrderSchema);
export default StaticOrder;
