import AgentFloat from "../models/agentFloat";
import FloatMovement from "../models/floatMovement";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import mongoose from "mongoose";
import { isCashOutType } from "./momoFee";

const round2 = (n: number) => Math.round(n * 100) / 100;

export const canCoverCashOut = (balanceGhs: number, amountGhs: number) =>
  Number(balanceGhs) + 0.001 >= Number(amountGhs);

export const getOrCreateFloat = async (agentId: mongoose.Types.ObjectId | string) => {
  const agent = new mongoose.Types.ObjectId(String(agentId));
  const existing = await AgentFloat.findOne({ agent });
  if (existing) return existing;
  return AgentFloat.create({ agent, balanceGhs: 0, lowThreshold: 200 });
};

export const NO_FLOAT_MESSAGE = "Agent float is below this cash-out";

/** Float not already promised to the agent's other unfinished cash-outs. */
export const availableFloatGhs = async (
  agentId: mongoose.Types.ObjectId | string,
  exceptRequestId?: unknown
): Promise<number> => {
  const [float, open] = await Promise.all([
    getOrCreateFloat(agentId),
    MobileMoneyRequest.find({
      deliveryPersonnel: agentId,
      status: { $in: ["pending", "assigned", "in_progress"] },
      ...(exceptRequestId ? { _id: { $ne: exceptRequestId } } : {}),
    }).select("type amount"),
  ]);
  const promised = open
    .filter((r) => isCashOutType(String(r.type)))
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  return round2(float.balanceGhs - promised);
};

/** Whether an agent has the cash for this request on top of their other jobs. */
export const agentCanTake = async (
  agentId: mongoose.Types.ObjectId | string,
  request: { _id?: unknown; type?: unknown; amount?: unknown }
): Promise<boolean> => {
  if (!isCashOutType(String(request.type))) return true;
  return canCoverCashOut(await availableFloatGhs(agentId, request._id), Number(request.amount));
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
