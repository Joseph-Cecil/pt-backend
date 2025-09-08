import { Request, Response } from "express";
import StaticOrder from "../models/staticOrder";

const createStaticOrder = async (req: Request, res: Response) => {
  try {
      // Validate request body
      const { staticOrder, name, phoneNumber, location, deliveryLocation, additionalInfo } = req.body;
      if (!staticOrder || !name || !phoneNumber || !deliveryLocation) {
          return res.status(400).json({ message: "Required fields are missing" });
      }

      const newStaticOrder = new StaticOrder(req.body);
      await newStaticOrder.save();

      // Auto-assign static order to delivery personnel (prefer by areaName, fallback to random)
      try {
          const locationValue = req.body.deliveryLocation || req.body.location || "";
          const rawArea = locationValue.toString();
          const area = rawArea.trim();
          
          let deliveryUser = null;
          
          // First try to find delivery personnel in same area
          if (area) {
              deliveryUser = await require("../models/user").default.findOne({ role: "delivery", areaName: new RegExp(area, "i") });
          }
          
          // If no delivery personnel in same area, assign randomly
          if (!deliveryUser) {
              const allDeliveryPersonnel = await require("../models/user").default.find({ role: "delivery" });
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

      res.status(201).json(newStaticOrder.toObject());
  } catch (error:any) {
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

const updateStaticOrder = async (req:Request, res:Response) => {
    try{
    const {orderId} = req.params;
    const {status, deliveryPersonnel} = req.body;

    if(!status && !deliveryPersonnel){
        return res.status(400).json({message: "No updates provided"});
    }

    const update: any = {};
    if (status) update.status = status;
    if (deliveryPersonnel) update.deliveryPersonnel = deliveryPersonnel;

    const updatedStaticOrder = await StaticOrder.findByIdAndUpdate(orderId, update, {new: true}).populate("deliveryPersonnel");

    if(!updatedStaticOrder){
        return res.status(404).json({message: "Static Order not found"});
    }

    res.json(updatedStaticOrder);
}catch(error) {
    console.log("Error updating Static Order Status", error);
    res.status(500).json({message:"Internal Server Error"});
}
}



 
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
    if (!order.get("deliveryPersonnel")) {
      order.set("deliveryPersonnel", (req as any).userId);
    }
    if (status) order.set("status", status);
    await order.save();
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
