import { Request, Response } from "express";
import { z } from "zod";
import { v2 as cloudinary } from "cloudinary";
import SystemSetting from "../models/systemSetting";
import Advert from "../models/advert";

const advertSchema = z.object({
  imageUrl: z.string().url().optional(),
  imageBase64: z.string().min(10).max(5_000_000).optional(),
  title: z.string().max(120).optional(),
  redirectLink: z.string().url().optional(),
  order: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
});

export const getBannerConfig = async (req: Request, res: Response) => {
  try {
    const settings = await SystemSetting.findOne();
    const isBannerEnabled = settings?.isBannerEnabled ?? false;
    const adverts = isBannerEnabled
      ? await Advert.find({ isActive: true }).sort({ order: 1, createdAt: -1 })
      : [];

    return res.json({ isBannerEnabled, adverts });
  } catch (error) {
    console.error("getBannerConfig error", error);
    return res.status(500).json({ message: "Failed to load banner config" });
  }
};

export const getAdminBannerConfig = async (req: Request, res: Response) => {
  try {
    const settings = await SystemSetting.findOne();
    const isBannerEnabled = settings?.isBannerEnabled ?? false;
    const adverts = await Advert.find().sort({ order: 1, createdAt: -1 });

    return res.json({ isBannerEnabled, adverts });
  } catch (error) {
    console.error("getAdminBannerConfig error", error);
    return res.status(500).json({ message: "Failed to load banner config" });
  }
};

export const toggleBanner = async (req: Request, res: Response) => {
  const parsed = z
    .object({
      enabled: z.boolean(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid payload" });
  }

  try {
    const setting = await SystemSetting.findOneAndUpdate(
      {},
      { isBannerEnabled: parsed.data.enabled },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ isBannerEnabled: setting.isBannerEnabled });
  } catch (error) {
    console.error("toggleBanner error", error);
    return res.status(500).json({ message: "Unable to update banner setting" });
  }
};

export const createAdvert = async (req: Request, res: Response) => {
  const parsed = advertSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ message: parsed.error.errors.map((e) => e.message).join(", ") });
  }

  const { imageBase64, imageUrl, ...rest } = parsed.data;

  if (!imageBase64 && !imageUrl) {
    return res.status(400).json({ message: "Image is required" });
  }

  try {
    let finalImageUrl = imageUrl;
    if (imageBase64) {
      const upload = await cloudinary.uploader.upload(imageBase64, {
        folder: "adverts",
        invalidate: true,
      });
      finalImageUrl = upload.secure_url;
    }

    const advert = await Advert.create({
      ...rest,
      imageUrl: finalImageUrl,
    });

    return res.status(201).json({ advert });
  } catch (error) {
    console.error("createAdvert error", error);
    return res.status(500).json({ message: "Failed to create advert" });
  }
};

export const deleteAdvert = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await Advert.findByIdAndDelete(id);
    return res.json({ message: "Advert deleted" });
  } catch (error) {
    console.error("deleteAdvert error", error);
    return res.status(500).json({ message: "Failed to delete advert" });
  }
};

