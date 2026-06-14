import mongoose from "mongoose";

const orderSchema = new mongoose.Schema({
    restaurant: {type:mongoose.Schema.Types.ObjectId, ref: "Restaurant"},
    user: {type: mongoose.Schema.Types.ObjectId, ref: "User"},
    deliveryDetails: {
        email: {type: String, required: true},
        name: {type: String, required: true},
        phoneNumber: {type: String, required: true},
        areaName: {type: String, required: true},
        streetName: {type: String, required: true},
        houseNumber: {type: String, required: true},
    }, 
    cartItems: [
        {
        menuItemId: {type: String, required: true},
        name: {type: String, required: true},
        quantity: {type: Number, required: true},
        price: {type: Number, required: true}
        }
    ],
    totalAmount:Number,
    deliveryFee: { type: Number, default: 0 },
    serviceFee: { type: Number, default: 0 },
    paidAmount: { type: Number },
    deliveryPersonnel: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    status: {
        type: String,
        enum: ["pending", "placed", "received", "preparing", "readyForPickup", "seen", "inProgress", "outForDelivery", "paid", "delivered"],
    },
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

// Compound indexes for the most common query patterns
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ restaurant: 1, status: 1 });
orderSchema.index({ deliveryPersonnel: 1, status: 1 });
orderSchema.index({ status: 1, updatedAt: -1 });

const Order = mongoose.model("Order", orderSchema);
export default Order;