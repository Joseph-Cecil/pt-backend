import { Request, Response } from "express";
import User from "../models/user";
import { findAreaByIdOrSlugOrName } from "../services/geo";
import { phoneLookupVariants, toE164Gh, toLocalGh } from "../utils/phone";

const getCurrentUser = async (req: Request, res: Response) => {
  try {
    const currentUser = await User.findOne({ _id: req.userId });
    if (!currentUser) {
      return res.status(404).json({ message: "User Not Found" });
    }

    res.json(currentUser);
  } catch (error) {
    console.log(error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

const updateCurrentUser = async (req: Request, res: Response) => {
  try {
    const { name, phoneNumber, areaName, streetName, houseNumber, homeAreaId } = req.body;
    const user = await User.findById(req.userId);

    if (!user) {
      return res.status(404).json({ message: "User Not Found" });
    }

    // The phone number is the sign-in name, so it can only move to a number
    // nobody else's account uses — in either stored form.
    let nextPhone: { local: string; e164: string } | null = null;
    if (typeof phoneNumber === "string" && phoneNumber.trim() && phoneNumber !== user.phoneNumber) {
      const e164 = toE164Gh(phoneNumber);
      if (!e164) {
        return res.status(400).json({ message: "Enter a valid Ghana phone number" });
      }
      const clash = await User.findOne({
        _id: { $ne: user._id },
        $or: [{ whatsappNumber: e164 }, { phoneNumber: { $in: phoneLookupVariants(e164) } }],
      }).select("_id");
      if (clash) {
        return res.status(409).json({
          message: "That phone number is already on another account.",
        });
      }
      nextPhone = { local: toLocalGh(e164) || phoneNumber.trim(), e164 };
    }

    if (typeof name === "string") user.name = name;
    if (nextPhone) {
      user.phoneNumber = nextPhone.local;
      user.set("whatsappNumber", nextPhone.e164);
    }
    if (typeof areaName === "string") user.areaName = areaName;
    if (typeof streetName === "string") user.streetName = streetName;
    if (typeof houseNumber === "string") user.houseNumber = houseNumber;

    const area = await findAreaByIdOrSlugOrName(homeAreaId || areaName);
    if (area) {
      user.set("homeAreaId", area._id);
      user.areaName = area.name;
    }

    await user.save();

    res.send(user);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Error Updating User" });
  }
};

export default {
  getCurrentUser,
  updateCurrentUser,
};
