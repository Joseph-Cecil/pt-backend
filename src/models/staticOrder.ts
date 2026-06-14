import mongoose from "mongoose";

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
        type: Number,
        required: true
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
    status: {
        type: String,
        default:"pending"
    },
    deliveryPersonnel: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, default: Date.now }
});

staticOrderSchema.index({ deliveryPersonnel: 1, status: 1 });
staticOrderSchema.index({ status: 1, createdAt: -1 });

const StaticOrder = mongoose.model("StaticOrder", staticOrderSchema);
export default StaticOrder;
