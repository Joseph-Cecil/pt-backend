import { Request, Response } from "express";
import User from "../models/user";
import { findAreaByIdOrSlugOrName } from "../services/geo";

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

    if (typeof name === "string") user.name = name;
    if (typeof phoneNumber === "string") user.phoneNumber = phoneNumber;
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
