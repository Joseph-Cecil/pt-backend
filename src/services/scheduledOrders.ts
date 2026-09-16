import ScheduledOrder from "../models/scheduledOrder";
import Restaurant from "../models/restaurant";
import Order from "../models/order";
import { BASE_DELIVERY_FEE_GHS } from "../utils/deliveryFees";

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
  if (cadence === "once") return d;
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
    const subtotal = (sched.cartItems || []).reduce(
      (s: number, i: any) => s + Number(i.price) * Number(i.quantity),
      0
    );
    const deliveryFee = BASE_DELIVERY_FEE_GHS;
    const tipGhs = Number(sched.tipGhs) || 0;
    const order = await Order.create({
      user: sched.user,
      restaurant: sched.restaurant,
      cartItems: sched.cartItems,
      deliveryDetails: sched.deliveryDetails,
      totalAmount: subtotal,
      deliveryFee,
      tipGhs,
      grandTotal: subtotal + deliveryFee + tipGhs,
      status: "placed",
      channel: "app",
      priority: true,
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
