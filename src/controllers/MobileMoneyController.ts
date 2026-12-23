import { Request, Response } from "express";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import User from "../models/user";
import { sendNewMomoRequestNotifications, sendStatusUpdateNotifications } from "../utils/orderNotifications";
import { generateTrackingId } from "../utils/tracking";
import { getPagination, buildPagination } from "../utils/pagination";
import { canMomoTransition, isAssignedTo } from "../utils/jobGuards";
import {
  quoteMomoFeeGhs,
  isCashOutType,
  isCashInType,
  normalizeMomoNetwork,
} from "../services/momoFee";
import {
  agentCanTake,
  applyFloatMovement,
  availableFloatGhs,
  canCoverCashOut,
  NO_FLOAT_MESSAGE,
} from "../services/float";
import { FINISHED_JOB_MESSAGE } from "../utils/settled";
import AgentFloat from "../models/agentFloat";

async function pickAgentForRequest(amount: number, cashOut: boolean, areaName?: string) {
  const query: any = { role: "delivery" };
  if (areaName) query.areaName = areaName;
  let candidates = await User.find(query);
  if (candidates.length === 0) {
    candidates = await User.find({ role: "delivery" });
  }
  if (!cashOut) return candidates[0]?._id ?? null;

  for (const agent of candidates) {
    if (canCoverCashOut(await availableFloatGhs(agent._id), amount)) return agent._id;
  }
  return null;
}

export const createRequest = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const user = await User.findById(userId);
    if (!user) return res.sendStatus(404);

    const { type, network, amount, notes, phoneNumber, customerName, streetName, houseNumber, areaName } = req.body;
    if (!type || !network || !amount || !phoneNumber || !customerName) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const fee = await quoteMomoFeeGhs(Number(amount));
    const cashOut = isCashOutType(type);
    const deliveryPersonnel = await pickAgentForRequest(
      Number(amount),
      cashOut,
      areaName || user.areaName || undefined
    );

    const mm = await MobileMoneyRequest.create({
      user: user._id,
      type,
      network: normalizeMomoNetwork(network),
      amount,
      fee,
      customerName,
      phoneNumber,
      areaName: areaName || user.areaName,
      streetName: streetName || user.streetName,
      houseNumber: houseNumber || user.houseNumber,
      notes,
      status: deliveryPersonnel ? "assigned" : "pending",
      deliveryPersonnel: deliveryPersonnel || null,
      trackingId: generateTrackingId("MM"),
      failureReason: cashOut && !deliveryPersonnel ? "no float" : null,
    });

    sendNewMomoRequestNotifications(mm).catch((e) =>
      console.error("❌ Failed to send mobile money request notifications", e)
    );

    if (deliveryPersonnel) {
      const { notifyMomoAssignedWhatsApp } = await import("../services/whatsappOrderHooks");
      notifyMomoAssignedWhatsApp(mm).catch((e) =>
        console.error("❌ Failed to enqueue MoMo WhatsApp", e)
      );
    }

    return res.status(201).json(mm);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to create request" });
  }
};

/**
 * Look up your own requests by the phone number they were placed for.
 *
 * This was public: any phone number returned that person's full mobile-money
 * history — amounts, addresses, names. Every request is created by a signed-in
 * customer, so it can simply be scoped to the caller.
 */
export const quoteFee = async (req: Request, res: Response) => {
  const amount = Number(req.query.amount);
  const feeGhs = await quoteMomoFeeGhs(Number.isFinite(amount) ? amount : 0);
  return res.json({ amount: Number.isFinite(amount) ? amount : 0, feeGhs });
};

export const trackByCode = async (req: Request, res: Response) => {
  try {
    const trackingId = String(req.params.trackingId || req.query.trackingId || "").trim();
    if (!trackingId) return res.status(400).json({ message: "Tracking code required" });
    const request = await MobileMoneyRequest.findOne({ trackingId });
    if (!request) return res.status(404).json({ message: "Request not found" });
    return res.json(request);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to track request" });
  }
};

export const trackByPhone = async (req: Request, res: Response) => {
  try {
    const { phone } = req.params as any;
    if (!phone) return res.status(400).json({ message: "Phone required" });

    const list = await MobileMoneyRequest.find({
      phoneNumber: phone,
      user: (req as any).userId,
    }).sort({ createdAt: -1 });

    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to fetch requests" });
  }
};

export const listAll = async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const [list, total] = await Promise.all([
      MobileMoneyRequest.find()
        .populate("user")
        .populate("deliveryPersonnel")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      MobileMoneyRequest.countDocuments(),
    ]);
    return res.json({ requests: list, pagination: buildPagination(total, page, limit) });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list requests" });
  }
};

export const listMine = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const list = await MobileMoneyRequest.find({ user: userId }).sort({ createdAt: -1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list requests" });
  }
};

export const listAssignedToMe = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const list = await MobileMoneyRequest.find({ deliveryPersonnel: userId }).sort({ createdAt: -1 });
    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list requests" });
  }
};

export const reassign = async (req: Request, res: Response) => {
  try {
    const { requestId, deliveryPersonnelId } = req.body;
    if (!requestId || !deliveryPersonnelId) return res.status(400).json({ message: "Missing fields" });
    const person = await User.findOne({ _id: deliveryPersonnelId, role: "delivery" });
    if (!person) return res.status(404).json({ message: "Delivery personnel not found" });
    const existing = await MobileMoneyRequest.findById(requestId);
    if (!existing) return res.status(404).json({ message: "Request not found" });

    // Assigning also sets the status back to "assigned", so a finished request
    // must never get here.
    if (["completed", "cancelled"].includes(existing.status || "")) {
      return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
    }

    if (!(await agentCanTake(person._id, existing))) {
      existing.set("failureReason", "no float");
      await existing.save();
      return res.status(409).json({
        message: NO_FLOAT_MESSAGE,
        code: "NO_FLOAT",
        failureReason: "no float",
      });
    }

    existing.set("deliveryPersonnel", person._id);
    existing.set("status", "assigned");
    existing.set("failureReason", null);
    await existing.save();

    const { notifyMomoAssignedWhatsApp } = await import("../services/whatsappOrderHooks");
    notifyMomoAssignedWhatsApp(existing).catch((e) =>
      console.error("❌ Failed to enqueue MoMo WhatsApp", e)
    );

    return res.json(existing);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to reassign" });
  }
};

export const updateStatus = async (req: Request, res: Response) => {
  try {
    const { requestId, status } = req.body;
    if (!requestId || !status) return res.status(400).json({ message: "Missing fields" });
    
    const valid = ["pending", "assigned", "in_progress", "completed", "cancelled"];
    if (!valid.includes(status)) return res.status(400).json({ message: "Invalid status" });
    
    const oldRequest = await MobileMoneyRequest.findById(requestId);
    if (!oldRequest) return res.status(404).json({ message: "Request not found" });

    const role = (req as any).role as string | undefined;
    const userId = (req as any).userId as string;
    if (role !== "superadmin" && !isAssignedTo(oldRequest.deliveryPersonnel, userId)) {
      return res.status(403).json({ message: "This request is not assigned to you" });
    }
    
    const oldStatus = oldRequest.status || "pending";
    if (role !== "superadmin" && !canMomoTransition(oldStatus, status)) {
      return res.status(400).json({
        message: `Cannot move mobile money request from "${oldStatus}" to "${status}"`,
      });
    }
    
    if (status === "completed" && oldStatus !== "completed" && oldRequest.deliveryPersonnel) {
      const kind = isCashOutType(oldRequest.type)
        ? "cashout"
        : isCashInType(oldRequest.type)
          ? "cashin"
          : null;
      if (kind) {
        try {
          await applyFloatMovement({
            agentId: oldRequest.deliveryPersonnel,
            kind,
            amountGhs: Number(oldRequest.amount),
            requestId: oldRequest._id,
          });
        } catch (err: any) {
          if (err?.code === "NO_FLOAT") {
            oldRequest.set("failureReason", "no float");
            await oldRequest.save();
            return res.status(409).json({
              message: "Insufficient agent float",
              code: "NO_FLOAT",
              failureReason: "no float",
            });
          }
          throw err;
        }
      }
    }

    // Saved through the document so the settled date is recorded.
    oldRequest.set("status", status);
    const updated = await oldRequest.save({ validateModifiedOnly: true });

    if (status !== oldStatus) {
      sendStatusUpdateNotifications(updated, oldStatus, "momo_request").catch((e) =>
        console.error("Failed to send momo status update notifications", e)
      );
    }

    return res.json(updated);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to update status" });
  }
};

export const listAgentFloats = async (_req: Request, res: Response) => {
  try {
    const agents = await User.find({ role: "delivery" }).select("name phoneNumber areaName");
    const floats = await AgentFloat.find({ agent: { $in: agents.map((a) => a._id) } });
    const map = new Map(floats.map((f) => [String(f.agent), f]));
    return res.json({
      floats: agents.map((agent) => {
        const row = map.get(String(agent._id));
        const balanceGhs = row?.balanceGhs ?? 0;
        const lowThreshold = row?.lowThreshold ?? 200;
        return {
          agent,
          balanceGhs,
          lowThreshold,
          low: balanceGhs < lowThreshold,
        };
      }),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to list floats" });
  }
};

export const topUpAgentFloat = async (req: Request, res: Response) => {
  try {
    const { agentId } = req.params;
    const amountGhs = Number(req.body.amountGhs);
    if (!Number.isFinite(amountGhs) || amountGhs <= 0) {
      return res.status(400).json({ message: "amountGhs must be positive" });
    }
    const person = await User.findOne({ _id: agentId, role: "delivery" });
    if (!person) return res.status(404).json({ message: "Delivery personnel not found" });
    const doc = await applyFloatMovement({
      agentId: person._id,
      kind: "topup",
      amountGhs,
      note: typeof req.body.note === "string" ? req.body.note : "admin top-up",
    });
    return res.json(doc);
  } catch (e: any) {
    return res.status(e?.status || 500).json({ message: e.message || "Top-up failed" });
  }
};

export default {
  createRequest,
  listAll,
  listMine,
  listAssignedToMe,
  reassign,
  updateStatus,
  trackByPhone,
  trackByCode,
  quoteFee,
  listAgentFloats,
  topUpAgentFloat,
};


