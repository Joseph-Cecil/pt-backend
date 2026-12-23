import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../models/user";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";
import { resolveRiderShareRates } from "../services/weeklyPayouts";
import { getMondaySundayRange } from "../utils/jobGuards";
import { FINISHED_JOB_MESSAGE, isLockedToRider, settledBetween } from "../utils/settled";
import { agentCanTake, NO_FLOAT_MESSAGE } from "../services/float";

// Get handler's delivery personnel
export const getMyDeliveryPersonnel = async (req: Request, res: Response) => {
  try {
    const handlerId = (req as any).userId;
    const deliveryPersonnel = await User.find({ 
      role: "delivery", 
      handlerId: handlerId 
    }).select("_id name email phoneNumber areaName createdAt");

    return res.json(deliveryPersonnel);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch delivery personnel" });
  }
};

// Get handler's analytics (sales, earnings, payouts)
/** Handler's weekly pay sheet (current week refreshed live). */
export const getMyHandlerPay = async (req: Request, res: Response) => {
  try {
    const { listHandlerPayouts } = await import("../services/platformLedgers");
    const rows = await listHandlerPayouts(new mongoose.Types.ObjectId(req.userId));
    return res.json({ payouts: rows });
  } catch (error) {
    console.error("Error fetching handler pay:", error);
    return res.status(500).json({ message: "Error fetching handler pay" });
  }
};

export const getHandlerAnalytics = async (req: Request, res: Response) => {
  try {
    const handlerId = (req as any).userId;
    const { period = "week" } = req.query;

    // Get handler's delivery personnel
    const deliveryPersonnel = await User.find({ 
      role: "delivery", 
      handlerId: handlerId 
    }).select("_id name email phoneNumber areaName");

    const deliveryPersonnelIds = deliveryPersonnel.map(dp => dp._id);

    // Calculate date range based on period
    const now = new Date();
    let startDate: Date;
    
    switch (period) {
      case "today":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case "week":
        // Mon–Sun payout week, matching weeklyPayouts & adminFinance.
        startDate = getMondaySundayRange(now).start;
        break;
      case "month":
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case "year":
        startDate = new Date(now.getFullYear(), 0, 1);
        break;
      default:
        startDate = new Date(0); // All time
    }

    // Get orders from delivery personnel — paid/delivered only (findings).
    const orders = await Order.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      status: { $in: ["paid", "delivered"] },
      ...settledBetween(startDate),
    }).populate("restaurant");

    // Get static orders
    const staticOrders = await StaticOrder.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      status: { $in: ["paid", "delivered"] },
      ...settledBetween(startDate),
    });

    // Get mobile money requests — completed only, by settled date (matches weeklyPayouts & dailyRemittance).
    const mobileMoneyRequests = await MobileMoneyRequest.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      status: "completed",
      ...settledBetween(startDate),
    });

    // Gas + wellness (delivered only, like weeklyPayouts) — were missing here.
    const gasOrders = await GasOrder.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      status: "delivered",
      ...settledBetween(startDate),
    });
    const wellnessOrders = await WellnessOrder.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      status: "delivered",
      ...settledBetween(startDate),
    });

    // Single rate source of truth — same rates weeklyPayouts pays riders with.
    const rates = await resolveRiderShareRates();

    // Calculate analytics
    const totalSales = orders.reduce((sum, order) => sum + (order.totalAmount || 0), 0);
    const totalStaticOrders = staticOrders.length;
    const totalMobileMoneyRequests = mobileMoneyRequests.length;

    // Rider earnings = Settings share of actual delivery fees (+ tips 100%
    // rider) and MoMo fees. Rates mirror weeklyPayouts exactly, incl. fallbacks
    // (missing fee → base fee; explicit ₵0 loyalty fee stays ₵0).
    // NOTE: platformShareGhs is Ago's residual share — NOT handler pay. There
    // is no handler payout in the ledger. `handlerEarnings` kept as alias.
    const deliveryShare = rates.deliverySharePct;
    const mmShare = rates.mmSharePct;
    const feeOr = (v: unknown, fallback: number) =>
      v == null ? fallback : Number(v) || 0;

    const completedMobileMoney = mobileMoneyRequests.filter(
      (r) => r.status === "completed"
    );

    const shopDeliveryFees = orders.reduce(
      (sum, order) => sum + feeOr((order as any).deliveryFee, rates.perOrderBaseFee),
      0
    );
    const shopTips = orders.reduce(
      (sum, order) => sum + (Number((order as any).tipGhs) || 0),
      0
    );
    const staticDeliveryFees = staticOrders.reduce(
      (sum, order) =>
        sum + feeOr((order as any).quote?.deliveryFeeGhs, rates.perOrderBaseFee),
      0
    );
    const gasDeliveryFees = gasOrders.reduce(
      (sum, order) => sum + feeOr((order as any).deliveryFee, 10),
      0
    );
    const wellnessDeliveryFees = wellnessOrders.reduce(
      (sum, order) => sum + feeOr((order as any).deliveryFee, 15),
      0
    );
    const totalDeliveryFees =
      shopDeliveryFees + staticDeliveryFees + gasDeliveryFees + wellnessDeliveryFees;
    const totalMomoFees = completedMobileMoney.reduce(
      (sum, r) => sum + (r.fee || 0),
      0
    );

    const totalDeliveryPersonnelEarnings =
      totalDeliveryFees * deliveryShare + shopTips + totalMomoFees * mmShare;
    const platformShareGhs =
      totalDeliveryFees * (1 - deliveryShare) + totalMomoFees * (1 - mmShare);

    // Get individual delivery personnel performance
    const personnelPerformance = await Promise.all(
      deliveryPersonnel.map(async (person) => {
        const personOrders = orders.filter(order => 
          order.deliveryPersonnel && order.deliveryPersonnel.toString() === person._id.toString()
        );
        const personStaticOrders = staticOrders.filter(order => 
          order.deliveryPersonnel && order.deliveryPersonnel.toString() === person._id.toString()
        );
        const personMobileMoneyRequests = mobileMoneyRequests.filter(request => 
          request.deliveryPersonnel && request.deliveryPersonnel.toString() === person._id.toString()
        );
        const personGasOrders = gasOrders.filter(order =>
          order.deliveryPersonnel && order.deliveryPersonnel.toString() === person._id.toString()
        );
        const personWellnessOrders = wellnessOrders.filter(order =>
          order.deliveryPersonnel && order.deliveryPersonnel.toString() === person._id.toString()
        );

        const personSales = personOrders.reduce((sum, order) => sum + (order.totalAmount || 0), 0);
        const personMomoFees = personMobileMoneyRequests
          .filter((r) => r.status === "completed")
          .reduce((sum, r) => sum + (r.fee || 0), 0);
        const personShopFees = personOrders.reduce(
          (sum, order) => sum + feeOr((order as any).deliveryFee, rates.perOrderBaseFee),
          0
        );
        const personTips = personOrders.reduce(
          (sum, order) => sum + (Number((order as any).tipGhs) || 0),
          0
        );
        const personStaticFees = personStaticOrders.reduce(
          (sum, order) =>
            sum + feeOr((order as any).quote?.deliveryFeeGhs, rates.perOrderBaseFee),
          0
        );
        const personGasFees = personGasOrders.reduce(
          (sum, order) => sum + feeOr((order as any).deliveryFee, 10),
          0
        );
        const personWellnessFees = personWellnessOrders.reduce(
          (sum, order) => sum + feeOr((order as any).deliveryFee, 15),
          0
        );
        const personDeliveryFees =
          personShopFees + personStaticFees + personGasFees + personWellnessFees;
        const personEarnings =
          personDeliveryFees * deliveryShare + personTips + personMomoFees * mmShare;

        return {
          _id: person._id,
          name: person.name,
          email: person.email,
          phoneNumber: person.phoneNumber,
          areaName: person.areaName,
          ordersCount: personOrders.length,
          staticOrdersCount: personStaticOrders.length,
          gasOrdersCount: personGasOrders.length,
          wellnessOrdersCount: personWellnessOrders.length,
          mobileMoneyRequestsCount: personMobileMoneyRequests.length,
          totalSales: personSales,
          earnings: personEarnings
        };
      })
    );

    return res.json({
      period,
      totalSales,
      totalOrders: orders.length,
      totalStaticOrders,
      totalGasOrders: gasOrders.length,
      totalWellnessOrders: wellnessOrders.length,
      totalMobileMoneyRequests,
      totalDeliveryPersonnelEarnings,
      // Ago platform residual — NOT paid to the handler. Alias kept for FE compat.
      platformShareGhs,
      handlerEarnings: platformShareGhs,
      deliveryPersonnelCount: deliveryPersonnel.length,
      personnelPerformance
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch analytics" });
  }
};

// Create delivery personnel (for handlers)
export const createDeliveryPersonnel = async (req: Request, res: Response) => {
  try {
    const handlerId = (req as any).userId;
    const { name, email, phoneNumber, areaName, streetName, houseNumber, password } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const newDeliveryPersonnel = new User({
      name,
      email,
      phoneNumber,
      areaName,
      streetName,
      houseNumber,
      passwordHash,
      role: "delivery",
      handlerId: handlerId,
      onboardingStatus: "documents_pending",
      isOnline: false,
    });

    await newDeliveryPersonnel.save();

    return res.status(201).json({
      message: "Delivery personnel created successfully",
      user: {
        _id: newDeliveryPersonnel._id,
        name: newDeliveryPersonnel.name,
        email: newDeliveryPersonnel.email,
        phoneNumber: newDeliveryPersonnel.phoneNumber,
        areaName: newDeliveryPersonnel.areaName,
        role: newDeliveryPersonnel.role
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to create delivery personnel" });
  }
};

// Get all handlers (for super admin)
export const getAllHandlers = async (req: Request, res: Response) => {
  try {
    const handlers = await User.find({ role: "handler" })
      .select("_id name email phoneNumber areaName createdAt");

    // Get delivery personnel count for each handler
    const handlersWithStats = await Promise.all(
      handlers.map(async (handler) => {
        const deliveryPersonnelCount = await User.countDocuments({
          role: "delivery",
          handlerId: handler._id
        });

        return {
          ...handler.toObject(),
          deliveryPersonnelCount
        };
      })
    );

    return res.json(handlersWithStats);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch handlers" });
  }
};

// Create handler (for super admin)
export const createHandler = async (req: Request, res: Response) => {
  try {
    const { name, email, phoneNumber, areaName, streetName, houseNumber, password } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User with this email already exists" });
    }

    // Create new handler
    const passwordHash = await bcrypt.hash(password, 10);

    const newHandler = new User({
      name,
      email,
      phoneNumber,
      areaName,
      streetName,
      houseNumber,
      passwordHash,
      role: "handler"
    });

    await newHandler.save();

    return res.status(201).json({
      message: "Handler created successfully",
      user: {
        _id: newHandler._id,
        name: newHandler.name,
        email: newHandler.email,
        phoneNumber: newHandler.phoneNumber,
        areaName: newHandler.areaName,
        role: newHandler.role
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to create handler" });
  }
};

// Get handler's delivery personnel details (for super admin)
export const getHandlerDeliveryPersonnel = async (req: Request, res: Response) => {
  try {
    const { handlerId } = req.params;
    
    const handler = await User.findById(handlerId);
    if (!handler || handler.role !== "handler") {
      return res.status(404).json({ message: "Handler not found" });
    }

    const deliveryPersonnel = await User.find({ 
      role: "delivery", 
      handlerId: handlerId 
    }).select("_id name email phoneNumber areaName createdAt");

    return res.json({
      handler: {
        _id: handler._id,
        name: handler.name,
        email: handler.email,
        phoneNumber: handler.phoneNumber,
        areaName: handler.areaName
      },
      deliveryPersonnel
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch delivery personnel" });
  }
};

// Superadmin: attach an existing delivery rider to a handler (or detach with
// handlerId: null). Riders created before handlerId existed on the schema have
// no link — that association was silently discarded and cannot be recovered, so
// they have to be re-assigned by hand.
export const assignPersonnelToHandler = async (req: Request, res: Response) => {
  try {
    const { personnelId } = req.params;
    const { handlerId } = req.body as { handlerId: string | null };

    const personnel = await User.findOne({ _id: personnelId, role: "delivery" });
    if (!personnel) {
      return res.status(404).json({ message: "Delivery personnel not found" });
    }

    if (handlerId) {
      const handler = await User.findOne({ _id: handlerId, role: "handler" });
      if (!handler) {
        return res.status(400).json({ message: "Handler not found" });
      }
      personnel.set("handlerId", handler._id);
    } else {
      personnel.set("handlerId", null);
    }

    await personnel.save();

    return res.json({
      _id: personnel._id,
      name: personnel.name,
      email: personnel.email,
      handlerId: personnel.get("handlerId"),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to assign delivery personnel" });
  }
};

// Superadmin: delivery riders with no handler yet — the re-linking worklist.
export const getUnassignedPersonnel = async (_req: Request, res: Response) => {
  try {
    const personnel = await User.find({
      role: "delivery",
      $or: [{ handlerId: null }, { handlerId: { $exists: false } }],
    }).select("_id name email phoneNumber areaName createdAt");
    return res.json(personnel);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to fetch unassigned personnel" });
  }
};

/**
 * Handlers always see their own team. Superadmin may pass handlerId to scope
 * one team; omitting it lists every delivery rider so the ops board is usable.
 */
const resolveOpsHandlerId = (
  req: Request
): { handlerId: string | null; error?: { status: number; message: string } } => {
  const role = (req as any).role as string | undefined;
  if (role === "superadmin") {
    const raw = String(
      (req.query as any)?.handlerId || (req.body as any)?.handlerId || ""
    ).trim();
    if (!raw) return { handlerId: null };
    if (!mongoose.Types.ObjectId.isValid(raw)) {
      return { handlerId: null, error: { status: 400, message: "Invalid handlerId" } };
    }
    return { handlerId: raw };
  }
  return { handlerId: String((req as any).userId) };
};

/**
 * Screen 19 + 50 ops board: unassigned/late queue, riders, zone performance, stage splits.
 */
export const getOpsBoard = async (req: Request, res: Response) => {
  try {
    const scope = resolveOpsHandlerId(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }
    const handlerId = scope.handlerId;
    const {
      computeStageSplits,
      findLateAndUnassigned,
      listHandlerRiders,
      zonePerformance,
    } = await import("../services/handlerOps");

    if (handlerId) {
      const handler = await User.findOne({ _id: handlerId, role: "handler" }).select("_id");
      if (!handler && (req as any).role === "superadmin") {
        return res.status(404).json({ message: "Handler not found" });
      }
    }

    const riders = await listHandlerRiders(handlerId);
    const riderIds = riders.map((r) => String(r._id));
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const delivered = await Order.find({
      deliveryPersonnel: { $in: riderIds },
      status: { $in: ["paid", "delivered"] },
      ...settledBetween(since),
    }).select(
      "acceptedAt arrivedAtShopAt pickedUpAt arrivedAtCustomerAt deliveredAt deliveryDetails restaurant"
    );

    const [late, zones] = await Promise.all([
      findLateAndUnassigned(riderIds),
      zonePerformance(riderIds, since),
    ]);

    const stages = computeStageSplits(delivered);

    // Fresh unassigned (not only late) for the Assign queue
    const unassignedShop = await Order.find({
      $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
      status: { $in: ["readyForPickup", "received", "preparing", "placed"] },
    })
      .populate("restaurant", "restaurantName areaName")
      .sort({ updatedAt: 1 })
      .limit(30);

    return res.json({
      handlerId,
      riders,
      unassignedShop,
      needsEye: late.needsEye,
      zones,
      stages,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to load ops board" });
  }
};

/** Handler assigns any job type to one of their riders. Superadmin may pass handlerId. */
export const assignJob = async (req: Request, res: Response) => {
  try {
    const scope = resolveOpsHandlerId(req);
    if (scope.error) {
      return res.status(scope.error.status).json({ message: scope.error.message });
    }
    const handlerId = scope.handlerId;
    const { kind, orderId, riderId } = req.body as {
      kind: string;
      orderId: string;
      riderId: string;
      handlerId?: string;
    };
    if (!kind || !orderId || !riderId) {
      return res.status(400).json({ message: "kind, orderId and riderId required" });
    }

    const riderFilter: Record<string, unknown> = { _id: riderId, role: "delivery" };
    if (handlerId) riderFilter.handlerId = handlerId;
    const rider = await User.findOne(riderFilter);
    if (!rider) {
      return res.status(handlerId ? 403 : 404).json({
        message: handlerId ? "Rider is not on your team" : "Rider not found",
      });
    }

    if (kind === "shop") {
      const order = await Order.findById(orderId);
      if (!order) return res.status(404).json({ message: "Order not found" });
      if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
      order.deliveryPersonnel = rider._id as any;
      await order.save();
      return res.json(order);
    }
    if (kind === "static") {
      const order = await StaticOrder.findById(orderId);
      if (!order) return res.status(404).json({ message: "Not found" });
      if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
      order.deliveryPersonnel = rider._id as any;
      await order.save();
      return res.json(order);
    }
    if (kind === "gas") {
      const GasOrder = (await import("../models/gasOrder")).default;
      const order = await GasOrder.findById(orderId);
      if (!order) return res.status(404).json({ message: "Not found" });
      if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
      order.deliveryPersonnel = rider._id as any;
      await order.save();
      return res.json(order);
    }
    if (kind === "wellness") {
      const WellnessOrder = (await import("../models/wellnessOrder")).default;
      const { redactWellnessForList } = await import("../services/wellnessDiscretion");
      const order = await WellnessOrder.findById(orderId);
      if (!order) return res.status(404).json({ message: "Not found" });
      if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
      order.deliveryPersonnel = rider._id as any;
      await order.save();
      return res.json(redactWellnessForList(order.toObject()));
    }
    if (kind === "momo") {
      const order = await MobileMoneyRequest.findById(orderId);
      if (!order) return res.status(404).json({ message: "Not found" });
      if (isLockedToRider(order)) return res.status(409).json({ message: FINISHED_JOB_MESSAGE });
      if (!(await agentCanTake(rider._id, order))) {
        return res.status(409).json({ message: NO_FLOAT_MESSAGE, code: "NO_FLOAT" });
      }
      (order as any).deliveryPersonnel = rider._id;
      await order.save();
      return res.json(order);
    }

    return res.status(400).json({ message: "Unknown kind" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to assign" });
  }
};
