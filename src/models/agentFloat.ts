import mongoose, { Schema } from "mongoose";

export interface AgentFloatDocument extends mongoose.Document {
  agent: mongoose.Types.ObjectId;
  balanceGhs: number;
  lowThreshold: number;
  updatedAt: Date;
}

const agentFloatSchema = new Schema<AgentFloatDocument>(
  {
    agent: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    balanceGhs: { type: Number, required: true, default: 0, min: 0 },
    lowThreshold: { type: Number, required: true, default: 200, min: 0 },
  },
  { timestamps: true }
);

const AgentFloat =
  mongoose.models.AgentFloat || mongoose.model<AgentFloatDocument>("AgentFloat", agentFloatSchema);

export default AgentFloat;
