import ScheduledOrder from "../models/scheduledOrder";
import Restaurant from "../models/restaurant";
import Order from "../models/order";
import User from "../models/user";
import { quoteDeliveryFeeGhs } from "../utils/deliveryFees";
import { findAreaByIdOrSlugOrName } from "./geo";

export const MAX_SCHEDULED_ITEM_QUANTITY = 100;
export const MAX_SCHEDULED_TIP_GHS = 200;

type ScheduledCartItem = { menuItemId: string; name: string; quantity: number; price: number };

/**
 * Names and prices always come from the shop's current menu, never the client.
 * Items no longer on the menu are returned in `missing` and left out.
 */
export const priceFromMenu = (
  menuItems: Array<{ _id: unknown; name?: string | null; price?: number | null }>,
  cartItems: Array<{ menuItemId?: unknown; quantity?: unknown }>
): { items: ScheduledCartItem[]; missing: string[] } => {
  const menu = new Map(menuItems.map((m) => [String(m._id), m]));
  const items: ScheduledCartItem[] = [];
  const missing: string[] = [];
  for (const c of cartItems) {
    const id = String(c.menuItemId ?? "");
    const menuItem = menu.get(id);
    if (!menuItem) {
      missing.push(id);
      continue;
    }
    items.push({
      menuItemId: id,
      name: menuItem.name ?? "",
      quantity: Number(c.quantity),
      price: menuItem.price ?? 0,
    });
  }
  return { items, missing };
};

export const nextFromCadence = (
  cadence: string,
  from: Date,
  daysOfWeek: number[],
  dayOfMonth?: number,
  timeOfDay = "12:00"
) => {
  const [hh, mm] = timeOfDay.split(":").map((n) => parseInt(n, 10) || 0);
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setHours(hh, mm, 0, 0);
  if (cadence === "once") {
    if (d <= from) d.setDate(d.getDate() + 1);
    return d;
  }
  if (cadence === "weekly") {
    const target = daysOfWeek[0] ?? d.getDay();
    for (let i = 1; i <= 8; i++) {
      const cand = new Date(d.getTime() + i * 24 * 60 * 60 * 1000);
      cand.setHours(hh, mm, 0, 0);
      if (cand.getDay() === target && cand > from) return cand;
    }
  }
  if (cadence === "monthly") {
    const day = Math.min(dayOfMonth || 1, 28);
    const cand = new Date(d);
    cand.setMonth(cand.getMonth() + 1);
    cand.setDate(day);
    cand.setHours(hh, mm, 0, 0);
    return cand;
  }
  return new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000);
};

/** Materialise due standing orders into real shop Orders. */
export const materializeDue = async (now = new Date()) => {
  const due = await ScheduledOrder.find({ active: true, nextRunAt: { $lte: now } }).limit(50);
  let created = 0;
  for (const sched of due) {
    const restaurant = await Restaurant.findById(sched.restaurant);
    if (!restaurant) {
      sched.set("active", false);
      await sched.save();
      continue;
    }
    // Menu prices may have changed since the schedule was saved.
    const { items } = priceFromMenu(restaurant.menuItems || [], sched.cartItems || []);
    const deliverTo = await findAreaByIdOrSlugOrName(sched.deliveryDetails?.areaName);
    const sellerArea = (restaurant as any).areaId
      ? await findAreaByIdOrSlugOrName(String((restaurant as any).areaId))
      : await findAreaByIdOrSlugOrName(restaurant.areaName);
    let deliveryFee: number | null = null;
    if (deliverTo && sellerArea && String(deliverTo.cluster) === String(sellerArea.cluster)) {
      deliveryFee = await quoteDeliveryFeeGhs(sellerArea.slug, deliverTo.slug).catch(() => null);
    }
    if (items.length === 0 || deliveryFee == null) {
      sched.set("active", false);
      await sched.save();
      continue;
    }

    const sameNeighbourhood = Boolean(
      deliverTo && sellerArea && String(deliverTo._id) === String(sellerArea._id)
    );
    let loyaltyCreditApplied = false;
    if (deliveryFee > 0 && sameNeighbourhood) {
      const credited = await User.findOneAndUpdate(
        { _id: sched.user, freeDeliveryCredits: { $gt: 0 } },
        { $inc: { freeDeliveryCredits: -1 } }
      );
      if (credited) {
        deliveryFee = 0;
        loyaltyCreditApplied = true;
      }
    }

    const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
    const tipGhs = Math.min(Number(sched.tipGhs) || 0, MAX_SCHEDULED_TIP_GHS);
    const order = await Order.create({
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
      deliveryAreaId: deliverTo!._id,
      sellerAreaId: sellerArea!._id,
      loyaltyCreditApplied,
    });
    created += 1;
    sched.set("lastMaterializedOrder", order._id);
    if (sched.cadence === "once") {
      sched.set("active", false);
    } else {
      sched.set(
        "nextRunAt",
        nextFromCadence(
          sched.cadence,
          now,
          sched.daysOfWeek || [],
          sched.dayOfMonth,
          sched.timeOfDay
        )
      );
    }
    await sched.save();
  }
  return { created, checked: due.length };
};
