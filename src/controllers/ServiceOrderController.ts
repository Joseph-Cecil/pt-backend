import { Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import Product from "../models/product";
import { generateTrackingId } from "../utils/tracking";
import { AdminOrderAlert, sendAdminOrderAlert } from "../utils/adminOrderAlert";
import { v2 as cloudinary } from "cloudinary";
import User from "../models/user";
import { notifyUser } from "../utils/push";
import UserSettings from "../models/UserSettings";
import { logAdminAction } from "../utils/audit";
import { redactWellnessForList } from "../services/wellnessDiscretion";
import { resolveServiceFeeConfig } from "../services/serviceFees";
import { maxGasFillGhs } from "../services/settingsLimits";
import { isAssignedTo } from "../utils/jobGuards";
import { FINISHED_JOB_MESSAGE, isLockedToRider } from "../utils/settled";
import { PromoError, claimPromoForOrder, computePromoDiscount } from "../services/promos";

const GAS_MIN_FILL_GHS = Number(process.env.GAS_MIN_FILL_GHS ?? 20);

/** Typical full-fill list prices (guide only — customers choose fill amount). */
const GAS_FULL_FILL_GUIDE: Record<string, number> = {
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
        quantity: z.literal(1),
        brandPreference: z.string().optional(),
        exchangeCylinder: z.literal(true),
        fillAmountGhs: z.number().min(GAS_MIN_FILL_GHS, `Minimum fill is ₵${GAS_MIN_FILL_GHS}`),
      })
    )
    .length(1, "One empty cylinder per request"),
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
    ageConfirmed: z.boolean().optional(),
    hiddenFromHistory: z.boolean().optional(),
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
  soldOut: z.boolean().optional(),
  requiresAgeConfirm: z.boolean().optional(),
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

const sendServiceAlert = async (
  alert: Omit<AdminOrderAlert, "customer"> & { phone: string; userId?: unknown }
) => {
  try {
    const { phone, userId, ...rest } = alert;
    const user = userId ? await User.findById(userId).select("name").lean() : null;
    await sendAdminOrderAlert({ ...rest, customer: { name: (user as any)?.name, phone } });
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
          exchangeCylinder: item.exchangeCylinder === true || item.exchangeCylinder === "true",
          fillAmountGhs: Number(item.fillAmountGhs),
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

    const item = items[0];
    const fees = await resolveServiceFeeConfig();
    const matchedCylinder = fees.gasCylinders.find(
      (c) => c.size.toLowerCase() === item.size.trim().toLowerCase()
    );
    if (!matchedCylinder) {
      return res.status(400).json({ message: `Unsupported cylinder size: ${item.size}` });
    }

    const fillAmountGhs = Math.round(item.fillAmountGhs * 100) / 100;
    const maxFillGhs = maxGasFillGhs(matchedCylinder.fullPriceGhs);
    if (fillAmountGhs > maxFillGhs) {
      return res.status(400).json({
        message: `The most you can fill a ${matchedCylinder.size} cylinder for is ₵${maxFillGhs}`,
      });
    }
    const subtotal = fillAmountGhs;
    const cylinderFees = 0;
    const promo = await claimPromoForOrder(req.body.promoCode, "gas");
    const { finalFee: gasDeliveryFee, discountGhs: promoDiscountGhs } = promo
      ? computePromoDiscount(fees.gasDeliveryFeeGhs, promo.discountPct)
      : { finalFee: fees.gasDeliveryFeeGhs, discountGhs: 0 };
    const totalAmount = subtotal + gasDeliveryFee;
    const trackingId = generateTrackingId("GAS");

    const order = await GasOrder.create({
      items: [
        {
          size: item.size,
          quantity: 1,
          brandPreference: item.brandPreference,
          exchangeCylinder: true,
          fillAmountGhs,
          pricePerUnit: fillAmountGhs,
          subtotal,
          cylinderFee: 0,
        },
      ],
      deliveryAddress,
      phoneNumber,
      notes,
      user: (req as any).userId || null,
      paymentMethod: paymentMethod ?? "cash",
      subtotal,
      deliveryFee: gasDeliveryFee,
      promoCode: promo?.code ?? null,
      promoDiscountGhs,
      cylinderFees,
      totalAmount,
      trackingId,
    });

    sendServiceAlert({
      kind: "gas",
      reference: trackingId,
      subtitle: `${item.size} cylinder`,
      phone: phoneNumber,
      userId: (req as any).userId,
      deliverTo: deliveryAddress,
      details: [
        { label: "Collect", value: `Empty ${item.size} cylinder` },
        ...(item.brandPreference ? [{ label: "Brand", value: item.brandPreference }] : []),
        { label: "Fill for", value: `GH₵${fillAmountGhs.toFixed(2)}` },
        { label: "Delivery fee", value: `GH₵${gasDeliveryFee.toFixed(2)}` },
        { label: "Payment", value: String(paymentMethod ?? "cash") },
      ],
      notes,
      totalGhs: totalAmount,
      totalLabel: "Customer pays",
      totalNote: promoDiscountGhs > 0 ? `Promo saved GH₵${promoDiscountGhs.toFixed(2)}` : undefined,
    });

    return res.status(201).json({
      message: "Gas order submitted successfully",
      orderId: order._id,
      trackingId,
      status: order.status,
      totalAmount,
      deliveryFee: gasDeliveryFee,
      promoDiscountGhs,
      fillAmountGhs,
      receiptReminder:
        "When the cylinder comes back, ask the rider for the plant receipt before they leave.",
    });
  } catch (error: any) {
    if (error instanceof PromoError) return res.status(400).json({ message: error.message });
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
      ageConfirmed,
      hiddenFromHistory,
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

      if (products.some((p) => p.get("soldOut"))) {
        return res.status(409).json({ message: "An item is sold out. Remove it and try again." });
      }

      if (products.some((p) => p.get("requiresAgeConfirm")) && !ageConfirmed) {
        return res.status(400).json({ message: "Confirm you are 18 or older for a restricted item." });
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

    const fees = await resolveServiceFeeConfig();
    const promo = await claimPromoForOrder(req.body.promoCode, "wellness");
    const { finalFee: wellnessDeliveryFee, discountGhs: promoDiscountGhs } = promo
      ? computePromoDiscount(fees.wellnessDeliveryFeeGhs, promo.discountPct)
      : { finalFee: fees.wellnessDeliveryFeeGhs, discountGhs: 0 };
    const totalAmount = subtotal + wellnessDeliveryFee;
    const trackingId = generateTrackingId("WEL");

    const userId = (req as any).userId || null;
    let hide = Boolean(hiddenFromHistory);
    if (userId) {
      const settings = await UserSettings.findOne({ user: userId }).lean();
      if ((settings as any)?.hideWellnessOrders) hide = true;
    }

    const order = await WellnessOrder.create({
      items: orderItems,
      deliveryAddress,
      phoneNumber,
      user: userId,
      isDiscretePackaging,
      notes,
      customRequest,
      subtotal,
      deliveryFee: wellnessDeliveryFee,
      promoCode: promo?.code ?? null,
      promoDiscountGhs,
      totalAmount,
      trackingId,
      hiddenFromHistory: hide,
    });

    sendServiceAlert({
      kind: "wellness",
      reference: trackingId,
      phone: phoneNumber,
      userId,
      deliverTo: deliveryAddress,
      warning: isDiscretePackaging ? "Discreet packaging requested." : null,
      request: customRequest || null,
      items: orderItems.map((i) => ({
        quantity: i.quantity,
        name: i.productBrand ? `${i.productName} (${i.productBrand})` : i.productName,
        amountGhs: i.lineTotal ?? 0,
      })),
      notes,
      totalGhs: totalAmount,
      totalLabel: "Customer pays",
      totalNote: `Includes delivery GH₵${wellnessDeliveryFee.toFixed(2)}`,
    });

    return res.status(201).json({
      message: "Wellness order submitted successfully",
      orderId: order._id,
      trackingId,
      status: order.status,
      totalAmount,
      deliveryFee: wellnessDeliveryFee,
      promoDiscountGhs,
    });
  } catch (error: any) {
    if (error instanceof PromoError) return res.status(400).json({ message: error.message });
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
      const fillAmountGhs = gasOrder.items?.[0]?.fillAmountGhs ?? gasOrder.subtotal;
      return res.json({
        orderType: "gas",
        orderId: gasOrder._id,
        trackingId: gasOrder.trackingId,
        status: gasOrder.status,
        statusHistory: gasOrder.statusHistory,
        totalAmount: gasOrder.totalAmount,
        fillAmountGhs,
        cylinderSize: gasOrder.items?.[0]?.size,
        askForReceipt: gasOrder.status === "delivered",
        receiptReminder:
          gasOrder.status === "delivered"
            ? "Ask the rider for the plant receipt before they leave."
            : "When the cylinder comes back, ask for the plant receipt.",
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

    const BinRequest = (await import("../models/binRequest")).default;
    const bin = await BinRequest.findOne({ $or: searchQuery });
    if (bin) {
      return res.json({
        orderType: "bin",
        orderId: bin._id,
        trackingId: bin.trackingId,
        status: bin.status,
        statusHistory: bin.statusHistory,
        totalAmount: bin.feeGhs,
        areaName: bin.areaName,
        landmark: bin.landmark,
        createdAt: bin.createdAt,
        updatedAt: bin.updatedAt,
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

// ─── Admin fulfilment ────────────────────────────────────────────────────────
//
// Gas and wellness orders previously had no management surface at all: they
// could be created and tracked, but never listed, progressed, or assigned, so
// `statusHistory` never moved past the entry written at creation and every
// customer's tracking page read "pending" forever.

const GAS_STATUSES = ["pending", "processing", "enroute", "delivered", "cancelled"];
const WELLNESS_STATUSES = ["pending", "processing", "packaging", "dispatched", "delivered", "cancelled"];

const modelFor = (type: string) =>
  type === "gas"
    ? { model: GasOrder, statuses: GAS_STATUSES }
    : type === "wellness"
      ? { model: WellnessOrder, statuses: WELLNESS_STATUSES }
      : null;

/** Admin: list gas or wellness orders, newest first. */
export const listServiceOrders = async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const entry = modelFor(type);
    if (!entry) return res.status(400).json({ message: "type must be gas or wellness" });

    const { status } = req.query as { status?: string };
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 25));

    const filter: Record<string, unknown> = {};
    if (status && entry.statuses.includes(status)) filter.status = status;

    const [orders, total] = await Promise.all([
      (entry.model as any)
        .find(filter)
        .populate("deliveryPersonnel", "_id name phoneNumber")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      (entry.model as any).countDocuments(filter),
    ]);

    const payload =
      type === "wellness"
        ? orders.map((order: Record<string, unknown>) => redactWellnessForList(order))
        : orders;

    return res.json({
      orders: payload,
      pagination: { total, page, pages: Math.ceil(total / limit), limit },
    });
  } catch (error) {
    console.error("listServiceOrders error", error);
    return res.status(500).json({ message: "Failed to load orders" });
  }
};

/** Admin: advance a gas or wellness order, appending to its status history. */
export const updateServiceOrderStatus = async (req: Request, res: Response) => {
  try {
    const { type, orderId } = req.params;
    const entry = modelFor(type);
    if (!entry) return res.status(400).json({ message: "type must be gas or wellness" });

    const { status, note, deliveryPersonnelId } = req.body as {
      status?: string;
      note?: string;
      deliveryPersonnelId?: string;
    };

    if (status && !entry.statuses.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Expected one of: ${entry.statuses.join(", ")}`,
      });
    }
    if (!status && !deliveryPersonnelId) {
      return res.status(400).json({ message: "No updates provided" });
    }

    const order = await (entry.model as any).findById(orderId);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (deliveryPersonnelId) {
      if (!mongoose.Types.ObjectId.isValid(deliveryPersonnelId)) {
        return res.status(400).json({ message: "Invalid delivery personnel" });
      }
      const personnel = await User.findById(deliveryPersonnelId);
      // Riders take jobs normally; a superadmin may also assign a job to
      // themselves so they can pack + deliver it when no rider is around.
      const isSelfAssign =
        personnel?.role === "superadmin" &&
        String(personnel._id) === String((req as any).userId);
      if (!personnel || (personnel.role !== "delivery" && !isSelfAssign)) {
        return res.status(400).json({ message: "Invalid delivery personnel" });
      }
      if (isLockedToRider(order) && !isAssignedTo(order.deliveryPersonnel, String(personnel._id))) {
        return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
      }
      order.deliveryPersonnel = personnel._id;
    }

    if (status && status !== order.status) {
      order.status = status;
      order.statusHistory = [
        ...(order.statusHistory || []),
        { status, changedAt: new Date(), note: note || undefined },
      ];
    }

    await order.save();

    // Tell the customer, when we know who they are. Orders placed anonymously
    // have no user to notify — they rely on the tracking id instead.
    if (order.user && status) {
      const customer = await User.findById(order.user);
      if (customer) {
        const isGasDelivered = type === "gas" && status === "delivered";
        notifyUser(customer, {
          title: isGasDelivered ? "Gas delivered" : "📦 Order update",
          body: isGasDelivered
            ? `Your gas ${order.trackingId} has arrived. Ask the rider for the plant receipt before they leave.`
            : type === "wellness"
              ? `Your wellness order ${order.trackingId} is now ${status}.`
              : `Your ${type} order ${order.trackingId} is now ${status}.`,
          orderId: order._id.toString(),
          type: type === "gas" ? "gas" : "wellness",
          data: {
            trackingId: order.trackingId,
            status,
            ...(isGasDelivered ? { askForReceipt: true } : {}),
          },
        }).catch((e) => console.error("Failed to notify service order customer", e));
      }
    }

    if (status) {
      const { notifyServiceStatusWhatsApp } = await import("../services/whatsappOrderHooks");
      notifyServiceStatusWhatsApp(
        order,
        type === "wellness" ? "wellness" : "gas",
        status
      ).catch((e) => console.error("Failed to enqueue service WhatsApp", e));
    }

    return res.json(
      type === "wellness" ? redactWellnessForList(order.toObject()) : order
    );
  } catch (error) {
    console.error("updateServiceOrderStatus error", error);
    return res.status(500).json({ message: "Failed to update order" });
  }
};

/** Admin: counts by status, for the dashboard header. */
export const getServiceOrderSummary = async (_req: Request, res: Response) => {
  try {
    const summarize = async (model: any, statuses: string[]) => {
      const grouped = await model.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]);
      const counts = Object.fromEntries(statuses.map((s) => [s, 0]));
      grouped.forEach((g: any) => {
        if (g._id in counts) counts[g._id] = g.count;
      });
      return { counts, total: grouped.reduce((s: number, g: any) => s + g.count, 0) };
    };

    const [gas, wellness] = await Promise.all([
      summarize(GasOrder, GAS_STATUSES),
      summarize(WellnessOrder, WELLNESS_STATUSES),
    ]);

    return res.json({ gas, wellness });
  } catch (error) {
    console.error("getServiceOrderSummary error", error);
    return res.status(500).json({ message: "Failed to load summary" });
  }
};

export const getWellnessOrderContents = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const reason = String(req.query.reason || req.body?.reason || "").trim();
    if (reason.length < 8) {
      return res.status(400).json({ message: "A reason of at least 8 characters is required" });
    }
    const order = await WellnessOrder.findById(id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    await logAdminAction({
      actor: String((req as any).userId),
      action: "wellness.contents.read",
      targetModel: "WellnessOrder",
      targetId: String(order._id),
      metadata: { reason, trackingId: order.trackingId },
      ip: req.ip,
    });

    return res.json({
      orderId: order._id,
      trackingId: order.trackingId,
      items: order.items,
      customRequest: order.customRequest,
      notes: order.notes,
    });
  } catch (error) {
    console.error("getWellnessOrderContents error", error);
    return res.status(500).json({ message: "Failed to load contents" });
  }
};
