import { Request, Response } from "express";
import mongoose from "mongoose";
import Restaurant from "../models/restaurant";
import User from "../models/user";
import Order from "../models/order";
import Review from "../models/review";
import { sendStatusUpdateNotifications } from "../utils/orderNotifications";
import {
  blockedUntilPriced,
  canDeliveryTransition,
  isTerminalOrderStatus,
  isValidStatus,
  PRICES_UNCONFIRMED_MESSAGE,
} from "../utils/orderStatus";
import { isAssignedTo, paidAmountAllowed } from "../utils/jobGuards";
import { orderForStaff } from "../utils/orderView";
import { getPagination } from "../utils/pagination";
import { finishPlacingOrder, resolveDelivery } from "../services/orderPlacement";
import { isSoldOut, shopUnavailableReason } from "../services/shopAvailability";
import {
  cancellationQuoteFor,
  customerCanCancelOrder,
  CUSTOMER_CANCEL_LOCKED_MESSAGE,
  grantLoyaltyOnDelivered,
  stampJobTime,
} from "../services/orderLifecycle";
import SavedAddress from "../models/savedAddress";
import { resolveAttributedCampaign, bumpAttributedOrder } from "./AdsController";
import { AD_SOURCE_COOKIE } from "../config/adRates";
import {
  PromoError,
  computePromoDiscount,
  consumePromoUse,
  findUsablePromo,
  normalizePromoCode,
  type AppliedPromo,
} from "../services/promos";

// Client-generated ids for items the customer described themselves
export const CUSTOM_ITEM_PREFIX = "custom-";
const MAX_CUSTOM_ITEM_PRICE = 10000; // mirrors the cap the cart form enforces
const MAX_CUSTOM_ITEM_NAME = 200;
const MAX_ITEM_QUANTITY = 100;

const getMyorders = async (req: Request, res: Response) => {
  try {
    // Bounded: a customer's history grows without limit, and this is fetched on
    // every visit to the order status page.
    const { limit, skip } = getPagination(req, 50);
    const orders = await Order.find({ user: req.userId })
      .populate("restaurant")
      .populate("user")
      // Customers only need to reach the rider, not the rider's account record.
      .populate("deliveryPersonnel", "name phoneNumber")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.json(orders);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "something went wrong" });
  }
};

const getRestaurantOrders = async (req: Request, res: Response) => {
  try {
    const restaurantId = req.params.restaurantId;
    const orders = await Order.find({ restaurant: restaurantId })
      .populate("restaurant")
      .populate("user");
    return res.json(orders);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

const getOrder = async (req: Request, res: Response) => {
  try {
    const order = await Order.findById(req.params.orderId)
      .populate("restaurant")
      .populate("user");
    if (!order) return res.sendStatus(404);
    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

type CartItem = {
  menuItemId: string;
  name: string;
  quantity: number;
  price: number;
};

type DeliveryDetails = {
  email: string;
  name: string;
  phoneNumber: string;
  areaName: string;
  streetName: string;
  houseNumber: string;
};

type CheckoutSessionRequest = {
  cartItems: CartItem[];
  deliveryDetails: DeliveryDetails;
  totalAmount: number;
  restaurantId: string;
  tipGhs?: number;
  promoCode?: string;
  channel?: "app" | "whatsapp";
  deliveryAreaId?: string;
  savedAddressId?: string;
  sourceAdCampaign?: string;
  idempotencyKey?: string;
};

const createCheckoutSession = async (req: Request, res: Response) => {
  try {
    const checkoutSessionRequest: CheckoutSessionRequest = req.body;

    // Validate request body
    if (
      !checkoutSessionRequest ||
      !Array.isArray(checkoutSessionRequest.cartItems) ||
      !checkoutSessionRequest.deliveryDetails ||
      !checkoutSessionRequest.restaurantId
    ) {
      return res.status(400).json({ message: "Invalid request data" });
    }
    if (checkoutSessionRequest.cartItems.length === 0) {
      return res.status(400).json({ message: "Your cart is empty. Add something first." });
    }

    const idempotencyKey = String(
      req.get("Idempotency-Key") ||
        (checkoutSessionRequest as { idempotencyKey?: string }).idempotencyKey ||
        ""
    )
      .trim()
      .slice(0, 128);
    if (!idempotencyKey) {
      return res.status(400).json({
        message: "Idempotency-Key header is required to place an order",
      });
    }
    const existing = await Order.findOne({
      user: req.userId,
      idempotencyKey,
    });
    if (existing) {
      return res.status(200).json(existing);
    }

    const { restaurantId } = checkoutSessionRequest;

    // Validate restaurantId and convert to ObjectId
    if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
      return res.status(400).json({ message: "Invalid restaurant ID" });
    }

    const restaurantObjectId = new mongoose.Types.ObjectId(restaurantId);
    const restaurant = await Restaurant.findById(restaurantObjectId);

    if (!restaurant) {
      return res.status(404).json({ message: "Restaurant not found" });
    }
    const unavailable = shopUnavailableReason(restaurant);
    if (unavailable) return res.status(400).json({ message: unavailable });

    // Validate cart items against restaurant's authoritative menu and calculate total server-side
    const menuItemMap = new Map(
      restaurant.menuItems.map((item) => [item._id.toString(), item])
    );

    // A custom item is one the customer described themselves because it is not
    // on the menu. It is identified by its id prefix, which the client
    // generates as `custom-<timestamp>`.
    const isCustomItem = (item: CartItem) =>
      typeof item.menuItemId === "string" && item.menuItemId.startsWith(CUSTOM_ITEM_PREFIX);

    for (const cartItem of checkoutSessionRequest.cartItems) {
      const quantity = Number(cartItem.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
        return res.status(400).json({ message: "Invalid item quantity" });
      }

      if (isCustomItem(cartItem)) {
        // Custom items carry a customer estimate rather than a shop price, so
        // they get their own bounds instead of a menu lookup.
        const name = typeof cartItem.name === "string" ? cartItem.name.trim() : "";
        if (!name) {
          return res.status(400).json({ message: "Custom items need a description" });
        }
        if (name.length > MAX_CUSTOM_ITEM_NAME) {
          return res.status(400).json({ message: "Custom item description is too long" });
        }
        const price = Number(cartItem.price);
        if (!Number.isFinite(price) || price <= 0 || price > MAX_CUSTOM_ITEM_PRICE) {
          return res.status(400).json({
            message: `Custom item price must be between 0 and ${MAX_CUSTOM_ITEM_PRICE}`,
          });
        }
        continue;
      }

      const menuItem = menuItemMap.get(cartItem.menuItemId);
      if (!menuItem) {
        return res.status(400).json({ message: `Menu item not found: ${cartItem.menuItemId}` });
      }
      if (isSoldOut(menuItem)) {
        return res.status(400).json({
          message: `${menuItem.name || "An item"} is sold out. Remove it from your cart to continue.`,
        });
      }
    }

    // Menu item prices always come from the server. Custom items are the one
    // exception and are explicitly marked as estimates the shop must confirm,
    // so an estimate can never be mistaken for a settled price.
    const calculatedTotal = checkoutSessionRequest.cartItems.reduce((sum, item) => {
      if (isCustomItem(item)) {
        return sum + Number(item.price) * Number(item.quantity);
      }
      const menuItem = menuItemMap.get(item.menuItemId)!;
      return sum + (menuItem.price ?? 0) * Number(item.quantity);
    }, 0);

    const hasCustomItems = checkoutSessionRequest.cartItems.some(isCustomItem);

    const delivery = await resolveDelivery(
      restaurant,
      checkoutSessionRequest.deliveryAreaId ||
        checkoutSessionRequest.deliveryDetails?.areaName
    );
    if ("error" in delivery) return res.status(400).json({ message: delivery.error });
    const { deliverTo, sellerArea } = delivery;
    let deliveryFee: number = delivery.deliveryFee;

    const tipGhs = Math.max(0, Number(checkoutSessionRequest.tipGhs) || 0);
    if (tipGhs > 200) {
      return res.status(400).json({ message: "Tip is too large" });
    }

    // Checked before any credit or promo is used up below.
    if (checkoutSessionRequest.savedAddressId) {
      const saved = await SavedAddress.findOne({
        _id: checkoutSessionRequest.savedAddressId,
        user: req.userId,
      });
      if (!saved) {
        return res.status(400).json({ message: "Saved address not found" });
      }
    }

    const sameNeighbourhood = String(deliverTo._id) === String(sellerArea._id);
    let loyaltyCreditApplied = false;
    if (deliveryFee > 0 && sameNeighbourhood) {
      const credited = await User.findOneAndUpdate(
        { _id: req.userId, freeDeliveryCredits: { $gt: 0 } },
        { $inc: { freeDeliveryCredits: -1 } },
        { new: true }
      );
      if (credited) {
        deliveryFee = 0;
        loyaltyCreditApplied = true;
      }
    }

    // Delivery discounts never stack: a referred friend's first-order discount
    // and a promo code compete, and the larger one wins. A free loyalty
    // delivery already beats both.
    let promoCode: string | null = null;
    let promoDiscountGhs = 0;
    if (deliveryFee > 0 && !loyaltyCreditApplied) {
      let promo: AppliedPromo | null = null;
      if (normalizePromoCode(checkoutSessionRequest.promoCode)) {
        try {
          promo = await findUsablePromo(checkoutSessionRequest.promoCode, "shop");
        } catch (err) {
          if (err instanceof PromoError) return res.status(400).json({ message: err.message });
          throw err;
        }
      }

      const {
        getReferralFirstOrderDiscountPct,
        computeReferralFirstOrderDeliveryFee,
      } = await import("../services/referral");
      const referralPct = await getReferralFirstOrderDiscountPct();
      let referralApplied = false;
      if (referralPct > 0 && (!promo || referralPct > promo.discountPct)) {
        const referredFirst = await User.findOneAndUpdate(
          {
            _id: req.userId,
            referredBy: { $ne: null },
            referralFirstOrderDiscountUsed: { $ne: true },
            completedOrdersCount: 0,
          },
          { $set: { referralFirstOrderDiscountUsed: true } },
          { new: true }
        );
        if (referredFirst) {
          const { finalFee } = computeReferralFirstOrderDeliveryFee(deliveryFee, referralPct);
          deliveryFee = finalFee;
          referralApplied = true;
        }
      }

      if (promo && !referralApplied) {
        if (!(await consumePromoUse(promo.promoId))) {
          return res.status(400).json({ message: "That promo code has just run out" });
        }
        const applied = computePromoDiscount(deliveryFee, promo.discountPct);
        deliveryFee = applied.finalFee;
        promoDiscountGhs = applied.discountGhs;
        promoCode = promo.code;
      }
    }

    const serviceFee = 0;
    const grandTotal = calculatedTotal + deliveryFee + serviceFee + tipGhs;

    // Build cart with authoritative server-side names and prices
    const sanitizedCartItems = checkoutSessionRequest.cartItems.map((item) => {
      if (isCustomItem(item)) {
        return {
          menuItemId: item.menuItemId,
          name: String(item.name).trim(),
          quantity: Number(item.quantity),
          price: Number(item.price),
          isCustom: true,
        };
      }
      const menuItem = menuItemMap.get(item.menuItemId)!;
      return {
        menuItemId: item.menuItemId,
        name: menuItem.name ?? item.name,
        quantity: Number(item.quantity),
        price: menuItem.price ?? 0,
        isCustom: false,
      };
    });

    const attributedCampaignId = await resolveAttributedCampaign(
      checkoutSessionRequest.sourceAdCampaign ||
        (req.cookies?.[AD_SOURCE_COOKIE] as string | undefined),
      restaurant._id as mongoose.Types.ObjectId
    );

    const newOrder = new Order({
      restaurant: restaurant,
      user: req.userId,
      status: "pending",
      deliveryDetails: checkoutSessionRequest.deliveryDetails,
      totalAmount: calculatedTotal,
      deliveryFee,
      promoCode,
      promoDiscountGhs,
      serviceFee,
      tipGhs,
      grandTotal,
      awaitingPriceConfirmation: hasCustomItems,
      cartItems: sanitizedCartItems,
      channel: checkoutSessionRequest.channel === "whatsapp" ? "whatsapp" : "app",
      deliveryAreaId: deliverTo._id,
      sellerAreaId: sellerArea._id,
      savedAddressId: checkoutSessionRequest.savedAddressId || undefined,
      loyaltyCreditApplied,
      sourceAdCampaign: attributedCampaignId || undefined,
      idempotencyKey,
      createdAt: new Date(),
    });

    try {
      await newOrder.save();
    } catch (err: any) {
      // Concurrent double-submit with the same key — return the winner.
      if (err?.code === 11000 && idempotencyKey) {
        const raced = await Order.findOne({ user: req.userId, idempotencyKey });
        if (raced) return res.status(200).json(raced);
      }
      throw err;
    }
    if (attributedCampaignId) {
      await bumpAttributedOrder(attributedCampaignId);
    }

    await finishPlacingOrder(newOrder, restaurant, { sellerArea, deliverTo });

    return res.status(201).json(newOrder);
  } catch (error: any) {
    console.log("Error:", error);
    res.status(500).json({ message: error.message || "Internal server error" });
  }
};

const updateOrderStatusByDelivery = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { status, paidAmount } = req.body as {
      status: string;
      paidAmount?: number;
    };
    const order = await Order.findById(orderId)
      .populate("restaurant")
      .populate("user");
    if (!order) return res.sendStatus(404);

    const role = (req as any).role as string | undefined;
    if (role !== "superadmin" && !isAssignedTo(order.deliveryPersonnel, (req as any).userId)) {
      return res.status(403).json({ message: "This order is not assigned to you" });
    }

    if (!isValidStatus(status)) {
      return res.status(400).json({ message: "Invalid order status" });
    }

    const oldStatus = order.status || "pending";

    if (!canDeliveryTransition(oldStatus, status)) {
      return res.status(400).json({
        message: `Cannot move order from "${oldStatus}" to "${status}"`,
      });
    }

    if (blockedUntilPriced(order.get("awaitingPriceConfirmation"), status)) {
      return res.status(400).json({ message: PRICES_UNCONFIRMED_MESSAGE });
    }

    // Update the order status
    order.status = status as any;
    stampJobTime(order, status);

    if (typeof paidAmount === "number") {
      if (!paidAmountAllowed(order.grandTotal, paidAmount)) {
        return res.status(400).json({
          message: `paidAmount must match the order total (₵${(order.grandTotal ?? 0).toFixed(2)})`,
        });
      }
      order.paidAmount = paidAmount;
    } else if (status === "paid" && typeof order.grandTotal === "number") {
      order.paidAmount = order.grandTotal;
    }

    await order.save();

    // After the save, so a refused or failed update can't earn a credit.
    if (oldStatus !== "delivered" && status === "delivered") {
      await grantLoyaltyOnDelivered(order.user);
    }

    console.log(`✅ Order ${orderId} status updated: ${oldStatus} → ${status}`);
    if (paidAmount) {
      console.log(`💰 Paid amount: ${paidAmount}`);
    }

    sendStatusUpdateNotifications(order, oldStatus, "restaurant_order").catch((e) =>
      console.error("❌ Failed to send status update notifications", e)
    );

    return res.json(role === "superadmin" ? order : orderForStaff(order));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

const cancellationFacts = (order: any) => ({
  status: order.status || undefined,
  totalAmount: order.totalAmount ?? undefined,
  deliveryFee: order.deliveryFee ?? undefined,
  tipGhs: order.tipGhs ?? undefined,
  grandTotal: order.grandTotal ?? undefined,
  awaitingPriceConfirmation: Boolean(order.awaitingPriceConfirmation),
  acceptedAt: order.acceptedAt,
  statusHistory: order.statusHistory,
});

const getCancellationQuote = async (req: Request, res: Response) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) return res.sendStatus(404);
    const role = (req as any).role as string | undefined;
    if (role !== "superadmin" && String(order.user) !== String(req.userId)) {
      return res.sendStatus(403);
    }
    if (order.get("cancellation")?.cancelledAt) {
      return res.status(400).json({ message: "Order already cancelled", cancellable: false });
    }
    if (
      role !== "superadmin" &&
      !customerCanCancelOrder(cancellationFacts(order))
    ) {
      return res.status(400).json({ message: CUSTOMER_CANCEL_LOCKED_MESSAGE, cancellable: false });
    }
    return res.json(cancellationQuoteFor(cancellationFacts(order)));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

const cancelOrder = async (req: Request, res: Response) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) return res.sendStatus(404);
    if (String(order.user) !== String(req.userId) && (req as any).role !== "superadmin") {
      return res.sendStatus(403);
    }
    if (order.get("cancellation")?.cancelledAt) {
      return res.status(400).json({ message: "Order already cancelled" });
    }
    if (isTerminalOrderStatus(order.status)) {
      return res.status(400).json({ message: "This order can no longer be cancelled" });
    }
    // Customers lose self-service cancel once the shop accepts (except while
    // custom-item prices are unconfirmed). Superadmin keeps an override so
    // support can still cancel for genuine problems.
    if (
      (req as any).role !== "superadmin" &&
      !customerCanCancelOrder(cancellationFacts(order))
    ) {
      return res.status(400).json({ message: CUSTOMER_CANCEL_LOCKED_MESSAGE, cancellable: false });
    }

    const quote = cancellationQuoteFor(cancellationFacts(order));

    const reason = String(req.body.reason || "").trim().slice(0, 200);
    order.set("cancellation", {
      cancelledAt: new Date(),
      cancelledBy: (req as any).role === "superadmin" ? "admin" : "customer",
      reason: reason || "Customer cancelled",
      refundGhs: quote.refundGhs,
      refundStatus: "pending",
    });
    order.status = "cancelled";
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: "cancelled",
      timestamp: new Date(),
      updatedBy: req.userId as any,
      updatedByRole: (req as any).role,
    } as any);
    // Unassign so cancelled jobs cannot stay on a rider board.
    order.deliveryPersonnel = undefined as any;
    await order.save();
    return res.json({ order, quote });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to cancel" });
  }
};

const rateOrder = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { score, comment, riderScore, riderComment } = req.body as {
      score: number;
      comment?: string;
      riderScore?: number;
      riderComment?: string;
    };
    const order = await Order.findById(orderId).populate("restaurant", "restaurantName areaName");
    if (!order) return res.sendStatus(404);
    if (order.user?.toString() !== (req as any).userId)
      return res.sendStatus(403);
    if (order.status !== "delivered")
      return res.status(400).json({ message: "Order not delivered yet" });

    const cleanComment = typeof comment === "string" ? comment.trim() : "";
    order.rating = { score, comment: cleanComment || undefined, createdAt: new Date() } as any;
    if (typeof riderScore === "number") {
      (order as any).riderRating = {
        score: riderScore,
        comment: typeof riderComment === "string" ? riderComment.trim() || undefined : undefined,
        createdAt: new Date(),
      };
    }
    await order.save();

    // If the customer wrote a review comment, create/update a pending Review
    // for admin moderation so approved reviews appear on the home & reviews pages.
    if (cleanComment.length >= 3) {
      const user = await User.findById(order.user).select("name areaName").lean();
      const restaurantDoc = order.restaurant as any;
      const authorName =
        (order.deliveryDetails as any)?.name || user?.name || "AgoDeliver customer";
      const areaName =
        (order.deliveryDetails as any)?.areaName ||
        restaurantDoc?.areaName ||
        user?.areaName ||
        undefined;

      await Review.findOneAndUpdate(
        { order: order._id },
        {
          user: order.user,
          order: order._id,
          restaurant: restaurantDoc?._id || order.restaurant || null,
          authorName: String(authorName).slice(0, 80),
          shopName: restaurantDoc?.restaurantName || undefined,
          areaName,
          score,
          riderScore: typeof riderScore === "number" ? riderScore : undefined,
          comment: cleanComment.slice(0, 1000),
          verifiedOrder: true,
          status: "pending",
        },
        { upsert: true, new: true }
      );
    }

    console.log(`⭐ Order ${orderId} rated: ${score}/5`);

    return res.json(order);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export default {
  getMyorders,
  createCheckoutSession,
  getRestaurantOrders,
  getOrder,
  updateOrderStatusByDelivery,
  rateOrder,
  getCancellationQuote,
  cancelOrder,
};