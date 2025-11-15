import { Request, Response } from "express";
import StaticOrder from "../models/staticOrder";
import { sendNewStaticOrderNotifications, sendStatusUpdateNotifications } from "../utils/orderNotifications";
import User from "../models/user";

const createStaticOrder = async (req: Request, res: Response) => {
  try {
    const { staticOrder, name, phoneNumber, location, deliveryLocation, additionalInfo } = req.body;
    if (!staticOrder || !name || !phoneNumber || !deliveryLocation) {
      return res.status(400).json({ message: "Required fields are missing" });
    }

    const newStaticOrder = new StaticOrder(req.body);
    await newStaticOrder.save();

    // Auto-assign delivery
    try {
      const locationValue = req.body.deliveryLocation || req.body.location || "";
      const area = locationValue.toString().trim();
      
      let deliveryUser = null;
      
      if (area) {
        deliveryUser = await User.findOne({ role: "delivery", areaName: new RegExp(area, "i") });
      }
      
      if (!deliveryUser) {
        const allDeliveryPersonnel = await User.find({ role: "delivery" });
        if (allDeliveryPersonnel.length > 0) {
          deliveryUser = allDeliveryPersonnel[Math.floor(Math.random() * allDeliveryPersonnel.length)];
        }
      }
      
      if (deliveryUser) {
        newStaticOrder.deliveryPersonnel = deliveryUser._id;
        await newStaticOrder.save();
      }
    } catch (autoErr) {
      console.log("Auto-assign static order failed", autoErr);
    }

    // ✅ Send notifications for new static order
    try {
      await sendNewStaticOrderNotifications(newStaticOrder);
      console.log("✅ Static order notifications sent successfully");
    } catch (e) {
      console.error("❌ Failed to send static order notifications", e);
    }

    res.status(201).json(newStaticOrder.toObject());
  } catch (error: any) {
    console.error("Error posting Static Order to backend:", error);
    if (error.name === "ValidationError") {
      res.status(400).json({ message: "Validation Error", details: error });
    } else {
      res.status(500).json({ message: "Internal Server Error" });
    }
  }
};


const getAllStaticOrders = async (req: Request, res: Response) => {
    try {
        const staticOrders = await StaticOrder.find().populate("deliveryPersonnel");

        res.json(staticOrders)
    } catch (error) {
        console.log(error);
        res.status(500).json({message: "Something went wrong"});
    }
};

const getStaticOrder = async (req: Request, res: Response) => {
    try {
        const staticOrderId = req.params.orderId;
         const staticOrder = await StaticOrder.findById(staticOrderId);

         if(!staticOrder) {
            return res.status(404).json({message: "Static Order not found"});
         }

         return res.json(staticOrder)
    } catch (error) {
        console.log(error);
        res.status(500).json({message: "Something went wrong"});
    }
}

const updateStaticOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status, deliveryPersonnel } = req.body;

    if (!status && !deliveryPersonnel) {
      return res.status(400).json({ message: "No updates provided" });
    }

    const oldOrder = await StaticOrder.findById(orderId);
    if (!oldOrder) {
      return res.status(404).json({ message: "Static Order not found" });
    }

    const oldStatus = oldOrder.status || "unknown";

    const update: any = {};
    if (status) update.status = status;
    if (deliveryPersonnel) update.deliveryPersonnel = deliveryPersonnel;

    const updatedStaticOrder = await StaticOrder.findByIdAndUpdate(
      orderId, 
      update, 
      { new: true }
    ).populate("deliveryPersonnel");

    // ✅ Send status update notifications if status changed
    if (status && status !== oldStatus) {
      try {
        await sendStatusUpdateNotifications(updatedStaticOrder, oldStatus, 'static_order');
      } catch (e) {
        console.error("Failed to send static order status update notifications", e);
      }
    }

    res.json(updatedStaticOrder);
  } catch (error) {
    console.log("Error updating Static Order Status", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};



 
// Delivery: list my static orders
export const getMyStaticOrders = async (req: Request, res: Response) => {
  try {
    const orders = await StaticOrder.find({ deliveryPersonnel: (req as any).userId });
    res.json(orders);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "Something went wrong" });
  }
};

// Delivery: update static order (status or self-assign)
export const updateStaticOrderByDelivery = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body as { status?: string };
    const order = await StaticOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: "Static Order not found" });
    
    const oldStatus = order.get("status") || "unknown";
    
    if (!order.get("deliveryPersonnel")) {
      order.set("deliveryPersonnel", (req as any).userId);
    }
    if (status) order.set("status", status);
    await order.save();

    // ✅ Send status update notifications
    if (status && status !== oldStatus) {
      try {
        await sendStatusUpdateNotifications(order, oldStatus, 'static_order');
      } catch (e) {
        console.error("Failed to send static order status update", e);
      }
    }

    res.json(order);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "Something went wrong" });
  }
};

// Public: track static orders by phone number
export const trackStaticOrdersByPhone = async (req: Request, res: Response) => {
  try {
    const phone = req.query.phoneNumber as string;
    if (!phone) return res.status(400).json({ message: "phoneNumber is required" });
    const orders = await StaticOrder.find({ phoneNumber: Number(phone) });
    res.json(orders);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "Something went wrong" });
  }
};

// Superadmin: re-assign static order to a different delivery personnel
export const reassignStaticOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { deliveryPersonnelId } = req.body;
    const order = await StaticOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: "Static Order not found" });
    const personnel = await require("../models/user").default.findOne({ _id: deliveryPersonnelId, role: "delivery" });
    if (!personnel) return res.status(400).json({ message: "Invalid delivery personnel" });
    order.deliveryPersonnel = personnel._id;
    await order.save();
    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to re-assign static order" });
  }
};
export default { createStaticOrder, getAllStaticOrders, getStaticOrder, updateStaticOrder, reassignStaticOrder };
