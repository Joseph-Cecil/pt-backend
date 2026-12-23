import { Request, Response } from "express";
import "../middleware/auth";
import Restaurant from "../models/restaurant";
import { listShopPayouts, upsertShopWeekPayout } from "../services/shopPayouts";
import { getMondaySundayRange } from "../utils/jobGuards";

const loadMine = async (req: Request, res: Response) => {
  const restaurant = await Restaurant.findOne({ user: req.userId }).select("+momoPayout");
  if (!restaurant) {
    res.status(404).json({ message: "Open a shop before you view payouts" });
    return null;
  }
  return restaurant;
};

export const listMine = async (req: Request, res: Response) => {
  try {
    const restaurant = await loadMine(req, res);
    if (!restaurant) return;
    const payouts = await listShopPayouts(restaurant._id as any);
    return res.json({
      commissionPct: 0,
      momoPayout: restaurant.get("momoPayout"),
      payouts,
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to load payouts" });
  }
};

export const refreshCurrent = async (req: Request, res: Response) => {
  try {
    const restaurant = await loadMine(req, res);
    if (!restaurant) return;
    const { start, end } = getMondaySundayRange(
      req.query.weekStart ? new Date(String(req.query.weekStart)) : new Date()
    );
    const doc = await upsertShopWeekPayout(restaurant._id as any, start, end);
    return res.json(doc);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: "Failed to refresh payout" });
  }
};

export default { listMine, refreshCurrent };
