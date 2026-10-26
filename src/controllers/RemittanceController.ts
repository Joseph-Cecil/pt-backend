import { Request, Response } from "express";
import {
  accraDateKey,
  adminClearRemittance,
  buildHandlerMoneyRollup,
  handlerConfirmRemittance,
  listRemittances,
  submitRiderRemittance,
  syncRiderRemittance,
} from "../services/dailyRemittance";
import { logAdminAction } from "../utils/audit";

export const getMyRemittance = async (req: Request, res: Response) => {
  try {
    const dateKey = String(req.query.date || accraDateKey());
    const doc = await syncRiderRemittance(req.userId as string, dateKey);
    return res.json(doc);
  } catch (e: any) {
    console.error(e);
    return res.status(400).json({ message: e.message || "Failed" });
  }
};

export const submitMyRemittance = async (req: Request, res: Response) => {
  try {
    const dateKey = String(req.body.date || accraDateKey());
    const declaredRemitGhs = Number(req.body.declaredRemitGhs);
    const note = req.body.note ? String(req.body.note) : undefined;
    const doc = await submitRiderRemittance({
      riderId: req.userId as string,
      dateKey,
      declaredRemitGhs,
      note,
    });
    return res.json(doc);
  } catch (e: any) {
    console.error(e);
    return res.status(400).json({ message: e.message || "Failed" });
  }
};

export const getHandlerRemittances = async (req: Request, res: Response) => {
  try {
    const dateKey = String(req.query.date || accraDateKey());
    const handlerId = req.userId as string;

    // Ensure today's rows exist for team riders who completed jobs
    const User = (await import("../models/user")).default;
    const riders = await User.find({ role: "delivery", handlerId }).select("_id");
    for (const r of riders) {
      await syncRiderRemittance(r._id, dateKey).catch(() => undefined);
    }

    const rows = await listRemittances({ dateKey, handlerId, limit: 100 });
    const summary = {
      dateKey,
      expectedRemitGhs: rows.reduce(
        (s, r) => s + Number(r.expectedRemitGhs || 0),
        0
      ),
      declaredRemitGhs: rows.reduce(
        (s, r) =>
          s + (r.declaredRemitGhs != null ? Number(r.declaredRemitGhs) : 0),
        0
      ),
      pendingConfirm: rows.filter((r) => r.status === "submitted").length,
      disputed: rows.filter((r) => r.status === "disputed").length,
      confirmed: rows.filter((r) => r.status === "handler_confirmed").length,
    };
    return res.json({ rows, summary });
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ message: e.message || "Failed" });
  }
};

export const confirmHandlerRemittance = async (req: Request, res: Response) => {
  try {
    const { remittanceId } = req.params;
    const confirm = req.body.confirm !== false && req.body.confirm !== "false";
    const disputeReason = req.body.disputeReason
      ? String(req.body.disputeReason)
      : undefined;
    const doc = await handlerConfirmRemittance({
      remittanceId,
      handlerId: req.userId as string,
      confirm,
      disputeReason,
    });
    return res.json(doc);
  } catch (e: any) {
    console.error(e);
    return res.status(400).json({ message: e.message || "Failed" });
  }
};

export const getAdminHandlerMoney = async (req: Request, res: Response) => {
  try {
    const dateKey = req.query.date
      ? String(req.query.date)
      : undefined;
    const data = await buildHandlerMoneyRollup(dateKey);
    return res.json(data);
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ message: e.message || "Failed" });
  }
};

export const clearAdminRemittance = async (req: Request, res: Response) => {
  try {
    const { remittanceId } = req.params;
    const doc = await adminClearRemittance({
      remittanceId,
      adminId: req.userId as string,
    });
    logAdminAction({
      actor: String(req.userId),
      action: "REMITTANCE_CLEAR",
      targetModel: "DailyRemittance",
      targetId: remittanceId,
      metadata: {
        dateKey: doc.dateKey,
        varianceGhs: doc.varianceGhs,
        status: doc.status,
      },
      ip: req.ip,
    });
    return res.json(doc);
  } catch (e: any) {
    console.error(e);
    return res.status(400).json({ message: e.message || "Failed" });
  }
};

export const listAdminRemittances = async (req: Request, res: Response) => {
  try {
    const dateKey = String(req.query.date || accraDateKey());
    const status = req.query.status ? String(req.query.status) : undefined;
    const rows = await listRemittances({ dateKey, status, limit: 200 });
    return res.json({ dateKey, rows });
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ message: "Failed" });
  }
};
