import mongoose from "mongoose";
import { settledAtPlugin } from "./plugins/settledAt";

const orderSchema = new mongoose.Schema({
    restaurant: {type:mongoose.Schema.Types.ObjectId, ref: "Restaurant"},
    user: {type: mongoose.Schema.Types.ObjectId, ref: "User"},
    deliveryDetails: {
        email: {type: String, default: ""},
        name: {type: String, required: true},
        phoneNumber: {type: String, required: true},
        areaName: {type: String, required: true},
        streetName: {type: String, default: ""},
        houseNumber: {type: String, default: ""},
        savedAddressId: { type: mongoose.Schema.Types.ObjectId, ref: "SavedAddress" },
    },
    deliveryAreaId: { type: mongoose.Schema.Types.ObjectId, ref: "Area", index: true },
    sellerAreaId: { type: mongoose.Schema.Types.ObjectId, ref: "Area", index: true },
    savedAddressId: { type: mongoose.Schema.Types.ObjectId, ref: "SavedAddress" },
    tipGhs: { type: Number, default: 0, min: 0 },
    channel: { type: String, enum: ["app", "whatsapp"], default: "app" },
    whatsappThreadId: { type: String, default: null, index: true },
    priority: { type: Boolean, default: false },
    loyaltyCreditApplied: { type: Boolean, default: false },
    sourceAdCampaign: { type: mongoose.Schema.Types.ObjectId, ref: "AdCampaign", default: null },
    cancellation: {
        cancelledAt: { type: Date },
        cancelledBy: { type: String, enum: ["customer", "vendor", "admin"] },
        reason: { type: String },
        refundGhs: { type: Number },
        refundStatus: { type: String, enum: ["pending", "sent", "failed"] },
        refundRef: { type: String },
    },
    rejection: {
        rejectedAt: { type: Date },
        reason: { type: String },
    },
    riderRating: {
        score: { type: Number, min: 1, max: 5 },
        comment: { type: String },
        createdAt: { type: Date },
    },
    acceptedAt: { type: Date },
    arrivedAtShopAt: { type: Date },
    pickedUpAt: { type: Date },
    arrivedAtCustomerAt: { type: Date },
    deliveredAt: { type: Date }, 
    cartItems: [
        {
        menuItemId: {type: String, required: true},
        name: {type: String, required: true},
        quantity: {type: Number, required: true},
        // For custom items this is the customer's ESTIMATE until the shop
        // confirms the real cost; for menu items it is always the shop's price.
        price: {type: Number, required: true},
        // Item the customer described themselves because it isn't on the menu
        // ("2 loaves of bread"). Priced by the customer as a guess, so the shop
        // must confirm the real figure before the order can be handed over.
        isCustom: {type: Boolean, default: false},
        // Set once the shop (or admin/rider) gives this item's real price.
        priceConfirmed: {type: Boolean, default: false},
        }
    ],
    // Items subtotal only — does NOT include delivery or service fees
    totalAmount:Number,
    // What the customer pays for delivery (after any promo).
    deliveryFee: { type: Number, default: 0 },
    // Promo discount absorbed by Ago — rider share is on deliveryFee + this.
    promoCode: { type: String, default: null },
    promoDiscountGhs: { type: Number, default: 0, min: 0 },
    serviceFee: { type: Number, default: 0 },
    // What the customer actually owes: items + delivery + service + tip.
    // Tip is excluded from vendor commission and rider delivery-share.
    grandTotal: { type: Number, default: 0 },
    // True while the order holds custom items the shop has not yet priced.
    // Blocks the handover to a rider — nobody should collect against a guess.
    awaitingPriceConfirmation: { type: Boolean, default: false },
    pricesConfirmedAt: { type: Date },
    paidAmount: { type: Number },
    deliveryPersonnel: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    idempotencyKey: {
        type: String,
        trim: true,
        sparse: true,
        index: true,
    },
    status: {
        type: String,
        enum: [
            "pending",
            "placed",
            "received",
            "preparing",
            "readyForPickup",
            "seen",
            "inProgress",
            "outForDelivery",
            "paid",
            "delivered",
            "cancelled",
            "rejected",
        ],
    },
    statusHistory: [
        {
            status: { type: String },
            timestamp: { type: Date, default: Date.now },
            updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
            updatedByRole: { type: String },
            note: { type: String },
        },
    ],
    shopConfirmed: { type: Boolean, default: false },
    shopConfirmedAt: { type: Date },
    rating: {
        score: { type: Number, min: 1, max: 5 },
        comment: { type: String },
        createdAt: { type: Date }
    },
    createdAt: {type: Date, default: Date.now},
    updatedAt: {type: Date, default: Date.now},
});

orderSchema.pre("save", function(next) {
  (this as any).updatedAt = new Date();
  next();
});

orderSchema.plugin(settledAtPlugin, { statuses: ["paid", "delivered"] });

// Compound indexes for the most common query patterns
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ restaurant: 1, status: 1 });
orderSchema.index({ deliveryPersonnel: 1, status: 1 });
orderSchema.index({ status: 1, updatedAt: -1 });
orderSchema.index({ status: 1, deliveryPersonnel: 1 });
orderSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);

const Order = mongoose.model("Order", orderSchema);
export default Order;