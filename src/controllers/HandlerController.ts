import { Request, Response } from "express";
import User from "../models/user";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import DeliveryPayout from "../models/deliveryPayout";
import Settings from "../models/settings";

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
export const getHandlerAnalytics = async (req: Request, res: Response) => {
  try {
    const handlerId = (req as any).userId;
    const { period = "week" } = req.query;

    // Get handler's delivery personnel
    const deliveryPersonnel = await User.find({ 
      role: "delivery", 
      handlerId: handlerId 
    }).select("_id");

    const deliveryPersonnelIds = deliveryPersonnel.map(dp => dp._id);

    // Calculate date range based on period
    const now = new Date();
    let startDate: Date;
    
    switch (period) {
      case "today":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case "week":
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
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

    // Get orders from delivery personnel
    const orders = await Order.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      createdAt: { $gte: startDate }
    }).populate("restaurant");

    // Get static orders
    const staticOrders = await StaticOrder.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      createdAt: { $gte: startDate }
    });

    // Get mobile money requests
    const mobileMoneyRequests = await MobileMoneyRequest.find({
      deliveryPersonnel: { $in: deliveryPersonnelIds },
      createdAt: { $gte: startDate }
    });

    // Get settings for fee calculations
    const settings = await Settings.findOne().sort({ effectiveFrom: -1 });

    // Calculate analytics
    const totalSales = orders.reduce((sum, order) => sum + (order.totalAmount || 0), 0);
    const totalStaticOrders = staticOrders.length;
    const totalMobileMoneyRequests = mobileMoneyRequests.length;

    // Calculate delivery personnel earnings
    const deliveryFeePercentage = settings?.deliveryFeePercentage || 60;
    const serviceFeePercentage = settings?.serviceFeePercentage || 60;
    const mobileMoneyFeeSharePercentage = settings?.mobileMoneyFeeSharePercentage || 60;

    const deliveryPersonnelEarnings = orders.reduce((sum, order) => {
      const totalAmount = order.totalAmount || 0;
      const deliveryFee = (totalAmount * deliveryFeePercentage) / 100;
      const serviceFee = (totalAmount * serviceFeePercentage) / 100;
      return sum + deliveryFee + serviceFee;
    }, 0);

    const mobileMoneyEarnings = mobileMoneyRequests.reduce((sum, request) => {
      return sum + ((request.fee * mobileMoneyFeeSharePercentage) / 100);
    }, 0);

    const totalDeliveryPersonnelEarnings = deliveryPersonnelEarnings + mobileMoneyEarnings;

    // Calculate handler earnings (remaining percentage)
    const handlerEarnings = totalSales - totalDeliveryPersonnelEarnings;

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

        const personSales = personOrders.reduce((sum, order) => sum + (order.totalAmount || 0), 0);
        const personEarnings = personOrders.reduce((sum, order) => {
          const totalAmount = order.totalAmount || 0;
          const deliveryFee = (totalAmount * deliveryFeePercentage) / 100;
          const serviceFee = (totalAmount * serviceFeePercentage) / 100;
          return sum + deliveryFee + serviceFee;
        }, 0) + personMobileMoneyRequests.reduce((sum, request) => {
          return sum + ((request.fee * mobileMoneyFeeSharePercentage) / 100);
        }, 0);

        return {
          _id: person._id,
          name: person.name,
          email: person.email,
          phoneNumber: person.phoneNumber,
          areaName: person.areaName,
          ordersCount: personOrders.length,
          staticOrdersCount: personStaticOrders.length,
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
      totalMobileMoneyRequests,
      totalDeliveryPersonnelEarnings,
      handlerEarnings,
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

    // Create new delivery personnel
    const bcrypt = require("bcryptjs");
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
      handlerId: handlerId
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
      .select("_id name email phoneNumber areaName createdAt")
      .populate({
        path: "handlerId",
        select: "name email"
      });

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
    const bcrypt = require("bcryptjs");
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
