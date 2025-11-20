import { Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import Product from "../models/product";
import { generateTrackingId } from "../utils/tracking";
import { sendEmail } from "../utils/emailServices";
import { v2 as cloudinary } from "cloudinary";

const ADMIN_EMAIL =
  process.env.ADMIN_ALERT_EMAIL ||
  process.env.TEST_EMAIL ||
  process.env.FROM_EMAIL ||
  "support@agodeliver.com";

const ADMIN_API_KEY = process.env.ADMIN_API_KEY;
const GAS_DELIVERY_FEE = Number(process.env.GAS_DELIVERY_FEE ?? 10);
const WELLNESS_DELIVERY_FEE = Number(process.env.WELLNESS_DELIVERY_FEE ?? 15);

const GAS_PRICE_TABLE: Record<string, number> = {
  "3kg": 25,
  "6kg": 50,
  "12.5kg": 120,
  "25kg": 230,
  "50kg": 450,
};

const gasOrderSchema = z.object({
  items: z
    .array(
      z.object({
        size: z.string().min(1),
        quantity: z.number().int().positive(),
        brandPreference: z.string().optional(),
        exchangeCylinder: z.boolean(),
      })
    )
    .min(1, "At least one cylinder is required"),
  deliveryAddress: z.string().min(5),
  phoneNumber: z.string().min(6),
  notes: z.string().optional(),
  paymentMethod: z.string().optional(),
});

const wellnessOrderSchema = z
  .object({
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          quantity: z.number().int().positive(),
        })
      )
      .default([]),
    deliveryAddress: z.string().min(5),
    phoneNumber: z.string().min(6),
    isDiscretePackaging: z.boolean(),
    notes: z.string().optional(),
    customRequest: z.string().max(500).optional(),
  })
  .refine(
    (data) => data.items.length > 0 || !!data.customRequest?.trim(),
    "Select at least one product or describe what you need"
  );

const productSchema = z.object({
  name: z.string().min(1),
  brand: z.string().optional(),
  price: z.number().nonnegative(),
  category: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  imageUrl: z.string().url().optional(),
  imageBase64: z
    .string()
    .min(10)
    .max(5_000_000)
    .optional(),
});

const buildValidationError = (error: z.ZodError) => {
  return error.errors.map((err) => err.message).join(", ");
};

const isAdminRequest = (req: Request) => {
  if (!ADMIN_API_KEY) {
    // If no API key configured, allow access (useful for development)
    return true;
  }
  const headerKey =
    (req.headers["x-admin-key"] as string) ||
    (req.headers["x-admin-secret"] as string);
  return headerKey === ADMIN_API_KEY;
};

const sendServiceAlert = async ({
  subject,
  summary,
}: {
  subject: string;
  summary: string;
}) => {
  try {
    await sendEmail({
      to: ADMIN_EMAIL,
      subject,
      html: `<p>${summary}</p>`,
      text: summary,
    });
  } catch (error) {
    console.error("Failed to send service alert email", error);
  }
};

export const createGasOrder = async (req: Request, res: Response) => {
  try {
    const coercedItems = Array.isArray(req.body.items)
      ? req.body.items.map((item: any) => ({
          ...item,
          quantity: Number(item.quantity),
        }))
      : [];
    const parsed = gasOrderSchema.safeParse({
      ...req.body,
      items: coercedItems,
    });

    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: buildValidationError(parsed.error) });
    }

    const { items, deliveryAddress, phoneNumber, notes, paymentMethod } =
      parsed.data;

    let subtotal = 0;
    let cylinderFees = 0;

    const normalizedItems = items.map((item) => {
      const pricePerUnit = GAS_PRICE_TABLE[item.size];
      if (!pricePerUnit) {
        throw new Error(`Unsupported cylinder size: ${item.size}`);
      }
      const subtotalForItem = pricePerUnit * item.quantity;
      subtotal += subtotalForItem;
      const cylinderFee = item.exchangeCylinder ? 0 : pricePerUnit * 0.8 * item.quantity;
      cylinderFees += cylinderFee;
      return {
        ...item,
        pricePerUnit,
        subtotal: subtotalForItem,
        cylinderFee,
      };
    });

    const totalAmount = subtotal + GAS_DELIVERY_FEE + cylinderFees;
    const trackingId = generateTrackingId("GAS");

    const order = await GasOrder.create({
      items: normalizedItems,
      deliveryAddress,
      phoneNumber,
      notes,
      paymentMethod: paymentMethod ?? "cash",
      subtotal,
      deliveryFee: GAS_DELIVERY_FEE,
      cylinderFees,
      totalAmount,
      trackingId,
    });

    sendServiceAlert({
      subject: `🔥 New Gas Order ${trackingId}`,
      summary: `A new gas order (${trackingId}) for ${phoneNumber} just came in. Total: ₵${totalAmount.toFixed(
        2
      )}.`,
    });

    return res.status(201).json({
      message: "Gas order submitted successfully",
      orderId: order._id,
      trackingId,
      status: order.status,
      totalAmount,
    });
  } catch (error: any) {
    console.error("createGasOrder error", error);
    return res
      .status(500)
      .json({ message: error.message || "Failed to submit gas order" });
  }
};

export const createWellnessOrder = async (req: Request, res: Response) => {
  try {
    const coercedItems = Array.isArray(req.body.items)
      ? req.body.items.map((item: any) => ({
          ...item,
          quantity: Number(item.quantity),
        }))
      : [];

    const parsed = wellnessOrderSchema.safeParse({
      ...req.body,
      items: coercedItems,
    });

    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: buildValidationError(parsed.error) });
    }

    const {
      items,
      deliveryAddress,
      phoneNumber,
      isDiscretePackaging,
      notes,
      customRequest,
    } = parsed.data;

    const productIds = items.map((item) => item.productId);
    let orderItems: {
      productId?: mongoose.Types.ObjectId;
      productName: string;
      productBrand?: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }[] = [];

    let subtotal = 0;

    if (productIds.length > 0) {
      const products = await Product.find({
        _id: { $in: productIds },
        isActive: true,
      });

      if (products.length !== productIds.length) {
        return res.status(400).json({
          message:
            "Some products are unavailable. Please refresh and try again.",
        });
      }

      const productMap = new Map(
        products.map((product) => [product._id.toString(), product])
      );

      orderItems = items.map((item) => {
        const product = productMap.get(item.productId);
        if (!product) {
          throw new Error("Product not found");
        }
        const lineTotal = product.price * item.quantity;
        subtotal += lineTotal;
        return {
          productId: product._id,
          productName: product.name,
          productBrand: product.brand,
          quantity: item.quantity,
          unitPrice: product.price,
          lineTotal,
        };
      });
    }

    const totalAmount = subtotal + WELLNESS_DELIVERY_FEE;
    const trackingId = generateTrackingId("WEL");

    const order = await WellnessOrder.create({
      items: orderItems,
      deliveryAddress,
      phoneNumber,
      isDiscretePackaging,
      notes,
      customRequest,
      subtotal,
      deliveryFee: WELLNESS_DELIVERY_FEE,
      totalAmount,
      trackingId,
    });

    sendServiceAlert({
      subject: `🩺 New Wellness Order ${trackingId}`,
      summary: `A new wellness order (${trackingId}) from ${phoneNumber} is waiting. Total: ₵${totalAmount.toFixed(
        2
      )}.`,
    });

    return res.status(201).json({
      message: "Wellness order submitted successfully",
      orderId: order._id,
      trackingId,
      status: order.status,
      totalAmount,
    });
  } catch (error: any) {
    console.error("createWellnessOrder error", error);
    return res
      .status(500)
      .json({ message: error.message || "Failed to submit wellness order" });
  }
};

export const getProducts = async (req: Request, res: Response) => {
  try {
    const category =
      typeof req.query.category === "string"
        ? req.query.category.toLowerCase()
        : undefined;
    const includeInactive = req.query.includeInactive === "true";

    const filters: Record<string, unknown> = {};
    if (!includeInactive) {
      filters.isActive = true;
    } else if (!isAdminRequest(req)) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (category && category !== "all") {
      filters.category = category;
    }

    const products = await Product.find(filters).sort({ createdAt: -1 });
    return res.json({ products });
  } catch (error) {
    console.error("getProducts error", error);
    return res.status(500).json({ message: "Failed to load products" });
  }
};

export const createProduct = async (req: Request, res: Response) => {
  try {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: buildValidationError(parsed.error) });
    }

    const { imageBase64, ...productPayload } = parsed.data;
    let finalImageUrl = productPayload.imageUrl;

    if (imageBase64) {
      try {
        const upload = await cloudinary.uploader.upload(imageBase64, {
          folder: "products",
          invalidate: true,
        });
        finalImageUrl = upload.secure_url;
      } catch (error) {
        console.error("Failed to upload product image", error);
        return res.status(500).json({ message: "Failed to upload product image" });
      }
    }

    const product = await Product.create({
      ...productPayload,
      imageUrl: finalImageUrl,
    });

    return res.status(201).json({ product });
  } catch (error) {
    console.error("createProduct error", error);
    return res.status(500).json({ message: "Failed to create product" });
  }
};

export const getTrackingInfo = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    if (!orderId) {
      return res.status(400).json({ message: "Order ID is required" });
    }

    const searchQuery: Record<string, unknown>[] = [{ trackingId: orderId }];
    if (mongoose.Types.ObjectId.isValid(orderId)) {
      searchQuery.push({ _id: new mongoose.Types.ObjectId(orderId) });
    }

    const gasOrder = await GasOrder.findOne({ $or: searchQuery });
    if (gasOrder) {
      return res.json({
        orderType: "gas",
        orderId: gasOrder._id,
        trackingId: gasOrder.trackingId,
        status: gasOrder.status,
        statusHistory: gasOrder.statusHistory,
        totalAmount: gasOrder.totalAmount,
        createdAt: gasOrder.createdAt,
        updatedAt: gasOrder.updatedAt,
      });
    }

    const wellnessOrder = await WellnessOrder.findOne({ $or: searchQuery });
    if (wellnessOrder) {
      return res.json({
        orderType: "wellness",
        orderId: wellnessOrder._id,
        trackingId: wellnessOrder.trackingId,
        status: wellnessOrder.status,
        statusHistory: wellnessOrder.statusHistory,
        totalAmount: wellnessOrder.totalAmount,
        createdAt: wellnessOrder.createdAt,
        updatedAt: wellnessOrder.updatedAt,
      });
    }

    return res.status(404).json({ message: "Order not found" });
  } catch (error) {
    console.error("getTrackingInfo error", error);
    return res.status(500).json({ message: "Failed to fetch tracking info" });
  }
};

export const getAdminAnalytics = async (req: Request, res: Response) => {
  try {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const [bestSellingProducts, gasStats, wellnessStats, customRequests] =
      await Promise.all([
        WellnessOrder.aggregate([
          { $unwind: "$items" },
          {
            $group: {
              _id: {
                productId: "$items.productId",
                name: "$items.productName",
                brand: "$items.productBrand",
              },
              totalQuantity: { $sum: "$items.quantity" },
              revenue: { $sum: "$items.lineTotal" },
            },
          },
          { $sort: { totalQuantity: -1 } },
          { $limit: 5 },
          {
            $project: {
              _id: 0,
              productId: "$_id.productId",
              name: "$_id.name",
              brand: "$_id.brand",
              totalQuantity: 1,
              revenue: 1,
            },
          },
        ]),
        GasOrder.aggregate([
          {
            $group: {
              _id: null,
              totalRevenue: { $sum: "$totalAmount" },
              totalOrders: { $sum: 1 },
            },
          },
        ]),
        WellnessOrder.aggregate([
          {
            $group: {
              _id: null,
              totalRevenue: { $sum: "$totalAmount" },
              totalOrders: { $sum: 1 },
            },
          },
        ]),
        WellnessOrder.aggregate([
          { $match: { customRequest: { $exists: true, $ne: "" } } },
          {
            $group: {
              _id: "$customRequest",
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1 } },
          { $limit: 5 },
          {
            $project: {
              _id: 0,
              request: "$_id",
              count: 1,
            },
          },
        ]),
      ]);

    const gasRequests = await GasOrder.aggregate([
      {
        $group: {
          _id: "$phoneNumber",
          orders: { $sum: 1 },
          lastOrderAt: { $max: "$createdAt" },
        },
      },
      { $sort: { orders: -1 } },
      { $limit: 5 },
    ]);

    const wellnessRequests = await WellnessOrder.aggregate([
      {
        $group: {
          _id: "$phoneNumber",
          orders: { $sum: 1 },
          lastOrderAt: { $max: "$createdAt" },
        },
      },
      { $sort: { orders: -1 } },
      { $limit: 5 },
    ]);

    const frequentRequestersMap = new Map<
      string,
      { phoneNumber: string; orders: number; lastOrderAt: Date }
    >();

    [...gasRequests, ...wellnessRequests].forEach((entry) => {
      const existing = frequentRequestersMap.get(entry._id);
      if (!existing) {
        frequentRequestersMap.set(entry._id, {
          phoneNumber: entry._id,
          orders: entry.orders,
          lastOrderAt: entry.lastOrderAt,
        });
        return;
      }
      existing.orders += entry.orders;
      if (entry.lastOrderAt > existing.lastOrderAt) {
        existing.lastOrderAt = entry.lastOrderAt;
      }
    });

    const frequentRequesters = Array.from(frequentRequestersMap.values())
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 5);

    return res.json({
      bestSellingProducts,
      revenueByCategory: {
        gas: gasStats[0] ?? { totalRevenue: 0, totalOrders: 0 },
        wellness: wellnessStats[0] ?? { totalRevenue: 0, totalOrders: 0 },
      },
      frequentRequests: {
        customRequests,
        frequentRequesters,
      },
    });
  } catch (error) {
    console.error("getAdminAnalytics error", error);
    return res.status(500).json({ message: "Failed to load analytics" });
  }
};

