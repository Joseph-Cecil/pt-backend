import ScheduledOrder from "../models/scheduledOrder";
import Restaurant from "../models/restaurant";
import Order from "../models/order";
import User from "../models/user";
import { logger } from "../utils/logger";
import { notifyUser } from "../utils/push";
import { nextFromCadence } from "../utils/cadence";
import { availableFromMenu, cartSubtotal, MAX_ITEM_QUANTITY, priceFromMenu } from "./menuPricing";
import { finishPlacingOrder, resolveDelivery } from "./orderPlacement";
import { shopUnavailableReason } from "./shopAvailability";

export { nextFromCadence, priceFromMenu };
export const MAX_SCHEDULED_ITEM_QUANTITY = MAX_ITEM_QUANTITY;
export const MAX_SCHEDULED_TIP_GHS = 200;

/** Later than this and the food is no longer wanted, so the run is skipped. */
export const MAX_LATE_MS = 2 * 60 * 60 * 1000;
/** Runs missed longer ago than this are dropped without a message. */
const TELL_CUSTOMER_WITHIN_MS = 24 * 60 * 60 * 1000;
type RunResult =
  | { outcome: "placed"; orderId: unknown }
  /** Nothing ordered this time; the schedule carries on. */
  | { outcome: "skipped"; reason: string }
  /** Can never work again, so the schedule stops. */
  | { outcome: "stopped"; reason: string };

const placeRun = async (sched: any): Promise<RunResult> => {
  const restaurant = await Restaurant.findById(sched.restaurant);
  if (!restaurant) return { outcome: "stopped", reason: "The shop is no longer on Ago." };

  const unavailable = shopUnavailableReason(restaurant);
  if (unavailable) return { outcome: "skipped", reason: unavailable };

  // Menu prices may have changed since the schedule was saved.
  const { items, onMenu } = availableFromMenu(restaurant.menuItems || [], sched.cartItems || []);
  if (onMenu === 0) {
    return { outcome: "stopped", reason: "Your items are no longer on the shop's menu." };
  }
  if (items.length === 0) return { outcome: "skipped", reason: "Your items are sold out today." };

  const delivery = await resolveDelivery(restaurant, sched.deliveryDetails?.areaName);
  if ("error" in delivery) {
    return { outcome: "stopped", reason: "The shop no longer delivers to your area." };
  }
  const { deliverTo, sellerArea } = delivery;

  let deliveryFee: number = delivery.deliveryFee;
  let loyaltyCreditApplied = false;
  if (deliveryFee > 0 && String(deliverTo._id) === String(sellerArea._id)) {
    const credited = await User.findOneAndUpdate(
      { _id: sched.user, freeDeliveryCredits: { $gt: 0 } },
      { $inc: { freeDeliveryCredits: -1 } }
    );
    if (credited) {
      deliveryFee = 0;
      loyaltyCreditApplied = true;
    }
  }

  const subtotal = cartSubtotal(items);
  const tipGhs = Math.min(Number(sched.tipGhs) || 0, MAX_SCHEDULED_TIP_GHS);
  let order;
  try {
    order = await Order.create({
      user: sched.user,
      restaurant: sched.restaurant,
      cartItems: items.map((i) => ({ ...i, isCustom: false })),
      deliveryDetails: sched.deliveryDetails,
      totalAmount: subtotal,
      deliveryFee,
      serviceFee: 0,
      tipGhs,
      grandTotal: subtotal + deliveryFee + tipGhs,
      status: "pending",
      channel: "app",
      priority: true,
      deliveryAreaId: deliverTo._id,
      sellerAreaId: sellerArea._id,
      loyaltyCreditApplied,
    });
  } catch (err) {
    if (loyaltyCreditApplied) {
      await User.updateOne({ _id: sched.user }, { $inc: { freeDeliveryCredits: 1 } });
    }
    throw err;
  }
  await finishPlacingOrder(order, restaurant, { sellerArea, deliverTo });
  return { outcome: "placed", orderId: order._id };
};

const tellCustomerNotPlaced = async (sched: any, reason: string) => {
  const customer = await User.findById(sched.user);
  if (!customer) return;
  await notifyUser(customer, {
    title: "Scheduled order not placed",
    body: `We didn't place your scheduled order. ${reason}`,
    type: "system",
  });
};

/** Materialise due standing orders into real shop Orders. */
export const materializeDue = async (now = new Date()) => {
  const due = await ScheduledOrder.find({ active: true, nextRunAt: { $lte: now } })
    .sort({ nextRunAt: 1 })
    .limit(50);
  let created = 0;

  for (const sched of due) {
    const runAt = sched.nextRunAt;
    const once = sched.cadence === "once";

    // Move the schedule on before ordering: only one process can win this
    // update, so two servers never place the same run twice.
    const claimed = await ScheduledOrder.findOneAndUpdate(
      { _id: sched._id, active: true, nextRunAt: runAt },
      once
        ? { $set: { active: false } }
        : {
            $set: {
              nextRunAt: nextFromCadence(
                sched.cadence,
                now,
                sched.daysOfWeek || [],
                sched.dayOfMonth,
                sched.timeOfDay
              ),
            },
          }
    );
    if (!claimed) continue;

    const lateMs = now.getTime() - runAt.getTime();
    let result: RunResult;
    if (lateMs > MAX_LATE_MS) {
      result = { outcome: "skipped", reason: "We missed its time. Please order again if you still want it." };
    } else {
      try {
        result = await placeRun(sched);
      } catch (err) {
        logger.error({ err, scheduleId: sched._id }, "Scheduled order failed; will retry");
        await ScheduledOrder.updateOne(
          { _id: sched._id },
          { $set: { active: true, nextRunAt: runAt } }
        );
        continue;
      }
    }

    // From here the run is settled; a failure below must not place it again.
    try {
      if (result.outcome === "placed") {
        created += 1;
        await ScheduledOrder.updateOne(
          { _id: sched._id },
          { $set: { lastMaterializedOrder: result.orderId } }
        );
        continue;
      }
      if (result.outcome === "stopped") {
        await ScheduledOrder.updateOne({ _id: sched._id }, { $set: { active: false } });
      }
      if (lateMs <= TELL_CUSTOMER_WITHIN_MS) await tellCustomerNotPlaced(sched, result.reason);
    } catch (err) {
      logger.error({ err, scheduleId: sched._id }, "Scheduled order follow-up failed");
    }
  }
  return { created, checked: due.length };
};