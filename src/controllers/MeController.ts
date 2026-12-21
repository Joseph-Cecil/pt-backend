import { Request, Response } from "express";
import mongoose from "mongoose";
import SavedAddress from "../models/savedAddress";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import BinRequest from "../models/binRequest";
import UserSettings from "../models/UserSettings";
import User from "../models/user";
import { findAreaByIdOrSlugOrName } from "../services/geo";
import { referralStatsFor } from "../services/referral";

export const listMyJobs = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const settings = await UserSettings.findOne({ user: userId }).lean();
    const hideWellness = Boolean((settings as any)?.hideWellnessOrders);

    const [shopOrders, staticOrders, gasOrders, wellnessOrders, mobileMoney, binRequests] =
      await Promise.all([
        Order.find({ user: userId })
          .populate("restaurant")
          .populate("deliveryPersonnel", "name phoneNumber")
          .sort({ createdAt: -1 })
          .limit(50)
          .lean(),
        StaticOrder.find({ user: userId }).sort({ createdAt: -1 }).limit(50).lean(),
        GasOrder.find({ user: userId }).sort({ createdAt: -1 }).limit(50).lean(),
        hideWellness
          ? Promise.resolve([])
          : WellnessOrder.find({
              user: userId,
              hiddenFromHistory: { $ne: true },
            })
              .sort({ createdAt: -1 })
              .limit(50)
              .lean(),
        MobileMoneyRequest.find({ user: userId })
          .sort({ createdAt: -1 })
          .limit(50)
          .lean(),
        BinRequest.find({ user: userId }).sort({ createdAt: -1 }).limit(50).lean(),
      ]);

    return res.json({
      shopOrders,
      staticOrders,
      gasOrders,
      wellnessOrders,
      mobileMoney,
      binRequests,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list jobs" });
  }
};

export const listAddresses = async (req: Request, res: Response) => {
  try {
    const addresses = await SavedAddress.find({ user: req.userId }).sort({
      isDefault: -1,
      updatedAt: -1,
    });
    return res.json(addresses);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to list addresses" });
  }
};

const addressFields = async (req: Request) => {
  const { label, areaId, areaName, streetName, houseNumber, landmark, riderNote, isDefault } =
    req.body;
  if (!label || !streetName || !houseNumber) {
    throw Object.assign(new Error("label, streetName and houseNumber are required"), {
      status: 400,
    });
  }
  const area = await findAreaByIdOrSlugOrName(areaId || areaName);
  return {
    label: String(label).trim().slice(0, 40),
    areaId: area?._id || null,
    areaName: area?.name || String(areaName || "").trim(),
    streetName: String(streetName).trim(),
    houseNumber: String(houseNumber).trim(),
    landmark: landmark ? String(landmark).trim() : "",
    riderNote: riderNote ? String(riderNote).trim() : "",
    isDefault: Boolean(isDefault),
  };
};

export const createAddress = async (req: Request, res: Response) => {
  try {
    const fields = await addressFields(req);
    if (!fields.areaName) {
      return res.status(400).json({ message: "Pick an area from the directory" });
    }
    if (fields.isDefault) {
      await SavedAddress.updateMany({ user: req.userId }, { $set: { isDefault: false } });
    }
    const created = await SavedAddress.create({ user: req.userId, ...fields });
    return res.status(201).json(created);
  } catch (err: any) {
    if (err.status === 400) return res.status(400).json({ message: err.message });
    console.error(err);
    return res.status(500).json({ message: "Failed to save address" });
  }
};

export const updateAddress = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid address id" });
    }
    const address = await SavedAddress.findOne({ _id: id, user: req.userId });
    if (!address) return res.status(404).json({ message: "Address not found" });

    const fields = await addressFields(req);
    if (fields.isDefault) {
      await SavedAddress.updateMany(
        { user: req.userId, _id: { $ne: address._id } },
        { $set: { isDefault: false } }
      );
    }
    Object.assign(address, fields);
    await address.save();
    return res.json(address);
  } catch (err: any) {
    if (err.status === 400) return res.status(400).json({ message: err.message });
    console.error(err);
    return res.status(500).json({ message: "Failed to update address" });
  }
};

export const deleteAddress = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = await SavedAddress.findOneAndDelete({ _id: id, user: req.userId });
    if (!deleted) return res.status(404).json({ message: "Address not found" });
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to delete address" });
  }
};

export const getReferralStats = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.userId).select("referralCode");
    const stats = await referralStatsFor(String(req.userId));
    return res.json({
      referralCode: user?.get("referralCode") || null,
      ...stats,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to load referral stats" });
  }
};
