import AgentFloat from "../models/agentFloat";
import FloatMovement from "../models/floatMovement";
import mongoose from "mongoose";

const round2 = (n: number) => Math.round(n * 100) / 100;

export const canCoverCashOut = (balanceGhs: number, amountGhs: number) =>
  Number(balanceGhs) + 0.001 >= Number(amountGhs);

export const getOrCreateFloat = async (agentId: mongoose.Types.ObjectId | string) => {
  const agent = new mongoose.Types.ObjectId(String(agentId));
  const existing = await AgentFloat.findOne({ agent });
  if (existing) return existing;
  return AgentFloat.create({ agent, balanceGhs: 0, lowThreshold: 200 });
};

export const applyFloatMovement = async ({
  agentId,
  kind,
  amountGhs,
  requestId,
  note,
}: {
  agentId: mongoose.Types.ObjectId | string;
  kind: "topup" | "cashout" | "cashin" | "adjust";
  amountGhs: number;
  requestId?: mongoose.Types.ObjectId | string | null;
  note?: string;
}) => {
  const delta =
    kind === "cashout" ? -Math.abs(amountGhs) : kind === "adjust" ? amountGhs : Math.abs(amountGhs);
  const doc = await getOrCreateFloat(agentId);
  const next = round2(doc.balanceGhs + delta);
  if (next < -0.001) {
    const err = Object.assign(new Error("Insufficient agent float"), { status: 409, code: "NO_FLOAT" });
    throw err;
  }
  doc.balanceGhs = Math.max(0, next);
  await doc.save();
  await FloatMovement.create({
    agent: doc.agent,
    request: requestId || null,
    kind,
    amountGhs: round2(amountGhs),
    balanceAfter: doc.balanceGhs,
    note,
  });
  return doc;
};
