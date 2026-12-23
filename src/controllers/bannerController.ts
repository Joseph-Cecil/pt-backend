import { Request, Response } from "express";
import { z } from "zod";
import { v2 as cloudinary } from "cloudinary";
import SystemSetting from "../models/systemSetting";
import Advert from "../models/advert";

const advertSchema = z.object({
  title: z.string().max(120).optional(),
  redirectLink: z.string().url().optional().or(z.literal("")),
  order: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
});

// Helper function to parse FormData body
const parseFormData = (body: any) => {
  return {
    title: body.title || undefined,
    redirectLink: body.redirectLink || undefined,
    order: body.order ? parseInt(body.order, 10) : 0,
    isActive: body.isActive === "true" || body.isActive === true,
  };
};

const uploadImage = async (file: Express.Multer.File) => {
  const image = file;
  const base64Image = image.buffer.toString("base64");
  const dataURI = `data:${image.mimetype};base64,${base64Image}`;

  const uploadResponse = await cloudinary.uploader.upload(dataURI, {
    folder: "adverts",
    invalidate: true,
  });
  return uploadResponse.secure_url;
};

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

/** Public: customer-facing delivery / service fees (admin Settings). */
export const getDeliveryConfig = async (_req: Request, res: Response) => {
  try {
    const { resolveServiceFeeConfig } = await import("../services/serviceFees");
    const {
      FEE_MIN_GHS,
      FEE_MAX_GHS,
      resolveCrossAreaFeesGhs,
    } = await import("../utils/deliveryFees");
    const { LAUNCH_AREAS } = await import("../config/launchGeo");
    const fees = await resolveServiceFeeConfig();
    const crossAreaFeesGhs = await resolveCrossAreaFeesGhs();
    return res.json({
      baseDeliveryFeeGhs: fees.shopDeliveryFeeGhs,
      feeMinGhs: FEE_MIN_GHS,
      feeMaxGhs: FEE_MAX_GHS,
      gasDeliveryFeeGhs: fees.gasDeliveryFeeGhs,
      wellnessDeliveryFeeGhs: fees.wellnessDeliveryFeeGhs,
      staticDeliveryFeeGhs: fees.staticDeliveryFeeGhs,
      staticShoppingFeeGhs: fees.staticShoppingFeeGhs,
      momoFeePct: fees.momoFeePct,
      momoFeeFloorGhs: fees.momoFeeFloorGhs,
      momoFeeCapGhs: fees.momoFeeCapGhs,
      gasCylinders: fees.gasCylinders,
      crossAreaFeesGhs,
      areas: LAUNCH_AREAS.map((a) => ({ slug: a.slug, name: a.name })),
    });
  } catch (error) {
    console.error("getDeliveryConfig error", error);
    return res.status(500).json({ message: "Failed to load delivery config" });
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
  try {
    if (!req.file) {
      return res.status(400).json({ message: "Image file is required" });
    }

    // Parse FormData values
    const parsedBody = parseFormData(req.body);
    
    const validated = advertSchema.safeParse(parsedBody);
    if (!validated.success) {
      return res
        .status(400)
        .json({ 
          message: validated.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(", ") 
        });
    }

    const imageUrl = await uploadImage(req.file as Express.Multer.File);

    const advert = await Advert.create({
      ...validated.data,
      imageUrl,
    });

    return res.status(201).json({ advert });
  } catch (error) {
    console.error("createAdvert error", error);
    return res.status(500).json({ message: "Failed to create advert" });
  }
};

export const updateAdvert = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    const advert = await Advert.findById(id);
    if (!advert) {
      return res.status(404).json({ message: "Advert not found" });
    }

    // Parse FormData values
    const parsedBody = parseFormData(req.body);
    
    const validated = advertSchema.safeParse(parsedBody);
    if (!validated.success) {
      return res
        .status(400)
        .json({ 
          message: validated.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(", ") 
        });
    }

    // Update fields
    advert.title = validated.data.title;
    advert.redirectLink = validated.data.redirectLink;
    advert.order = validated.data.order;
    advert.isActive = validated.data.isActive;

    // Update image if new file is provided
    if (req.file) {
      const imageUrl = await uploadImage(req.file as Express.Multer.File);
      advert.imageUrl = imageUrl;
    }

    await advert.save();
    return res.json({ advert });
  } catch (error) {
    console.error("updateAdvert error", error);
    return res.status(500).json({ message: "Failed to update advert" });
  }
};

export const deleteAdvert = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const advert = await Advert.findByIdAndDelete(id);
    
    if (!advert) {
      return res.status(404).json({ message: "Advert not found" });
    }
    
    return res.json({ message: "Advert deleted" });
  } catch (error) {
    console.error("deleteAdvert error", error);
    return res.status(500).json({ message: "Failed to delete advert" });
  }
};