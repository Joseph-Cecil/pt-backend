import mongoose, { Schema, Document } from 'mongoose';

interface IBreakdownItem {
  count: number;
  earnings: number;
}

interface IBreakdown {
  shopOrders: IBreakdownItem;
  mobileMoneyTransactions: IBreakdownItem;
  staticOrders: IBreakdownItem;
}

export interface IDeliveryPayout extends Document {
  deliveryPersonnel: mongoose.Types.ObjectId;
  weekStart: Date;
  weekEnd: Date;
  amount: number;
  isPaid: boolean;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  breakdown: IBreakdown;
}

const DeliveryPayoutSchema: Schema = new Schema(
  {
    deliveryPersonnel: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    weekStart: {
      type: Date,
      required: true,
      index: true
    },
    weekEnd: {
      type: Date,
      required: true
    },
    amount: {
      type: Number,
      required: true,
      default: 0
    },
    isPaid: {
      type: Boolean,
      default: false
    },
    paidAt: {
      type: Date
    },
    breakdown: {
      shopOrders: {
        count: { type: Number, default: 0 },
        earnings: { type: Number, default: 0 }
      },
      mobileMoneyTransactions: {
        count: { type: Number, default: 0 },
        earnings: { type: Number, default: 0 }
      },
      staticOrders: {
        count: { type: Number, default: 0 },
        earnings: { type: Number, default: 0 }
      }
    }
  },
  { timestamps: true }
);

// Create a compound index to ensure one payout per delivery personnel per week
DeliveryPayoutSchema.index({ deliveryPersonnel: 1, weekStart: 1 }, { unique: true });

export default mongoose.model<IDeliveryPayout>('DeliveryPayout', DeliveryPayoutSchema);