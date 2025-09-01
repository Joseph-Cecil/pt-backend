import Order from "../models/order";
import Restaurant from "../models/restaurant";
import { Request, Response } from "express";
import User from "../models/user";

const getOrder = async (req: Request, res: Response) => {
    try {
        const orderId = req.params.orderId;

        const order = await Order.findById(orderId);

        if(!order) {
            return res.status(404).json({message:"Order not found"})
        }

        res.json(order)
    } catch (error) {
        console.log(error);
        res.status(500).json({message: "something went wrong"});
    }
}

const getAllOrders = async (req: Request, res: Response) => {
  try {
    const orders = await Order.find().populate("restaurant").populate("user");
    const totalCollected = orders.reduce((sum, o) => sum + (o.get("paidAmount") || 0), 0);

    // Earnings per role
    const shopOwnerEarnings: Record<string, number> = {};
    const deliveryEarnings: Record<string, number> = {};

    for (const o of orders as any[]) {
      // Shop owner: sum paidAmount for orders of their restaurant
      const restaurant = await Restaurant.findById(o.restaurant).select("user");
      const ownerId = restaurant?.user?.toString?.();
      if (ownerId) {
        shopOwnerEarnings[ownerId] = (shopOwnerEarnings[ownerId] || 0) + (o.paidAmount || 0);
      }
      // Delivery personnel: sum paidAmount for orders they delivered
      const deliveryId = o.deliveryPersonnel?.toString?.() || o.deliveryPersonnel?._id?.toString?.();
      if (deliveryId) {
        deliveryEarnings[deliveryId] = (deliveryEarnings[deliveryId] || 0) + (o.paidAmount || 0);
      }
    }

    res.json({ orders, metrics: { totalCollected, shopOwnerEarnings, deliveryEarnings } });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Something went wrong" });
  }
};

const adminUpdateOrderStatus = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "order not found" });
    }

    order.status = status;
    await order.save();

    res.status(200).json(order);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "unable to update order status" });
  }
};

const verifyRestaurant = async (req: Request, res: Response) => {
  try {
    const { restaurantId } = req.params;
    const { verified } = req.body as { verified: boolean };
    
    // Find restaurant and populate the user field to get user information
    const restaurant = await Restaurant.findById(restaurantId).populate('user');
    
    if (!restaurant) {
      return res.status(404).json({ message: "Restaurant not found" });
    }
    
    // Update restaurant verification status
    restaurant.verified = verified;
    await restaurant.save();
    
    // If restaurant is being verified (not unverified) and has a user associated
    if (verified && restaurant.user) {
      // Get the user ID from the restaurant
      const userId = restaurant.user._id;
      
      if (userId) {
        // Update the user's role to shop_owner
        await User.findByIdAndUpdate(userId, { role: "shop_owner" });
        console.log(`User ${userId} role updated to shop_owner`);
      } else {
        console.log(`Restaurant ${restaurantId} has a user reference but no user ID`);
      }
    } else if (verified) {
      console.log(`Restaurant ${restaurantId} has no associated user`);
    }
    
    res.json(restaurant);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "unable to verify restaurant" });
  }
};

const disableRestaurant = async (req: Request, res: Response) => {
  try {
    const { restaurantId } = req.params;
    const { disabled } = req.body as { disabled: boolean };
    const restaurant = await Restaurant.findByIdAndUpdate(restaurantId, { disabled }, { new: true });
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found" });
    res.json(restaurant);
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "unable to disable restaurant" });
  }
};

const disableAllRestaurants = async (_req: Request, res: Response) => {
  try {
    await Restaurant.updateMany({}, { disabled: true });
    res.json({ message: "All restaurants disabled" });
  } catch (e) {
    console.log(e);
    res.status(500).json({ message: "unable to disable all restaurants" });
  }
};

export default { getAllOrders, adminUpdateOrderStatus, getOrder, verifyRestaurant, disableRestaurant, disableAllRestaurants };
