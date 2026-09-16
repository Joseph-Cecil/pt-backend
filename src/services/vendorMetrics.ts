import Order from "../models/order";
import Restaurant from "../models/restaurant";

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Recompute accept / rejection rates from recent shop decisions.
 * Rejection rate > 10% should push the shop down search ranking (stored, not computed per request).
 */
export const recomputeVendorRates = async (restaurantId: string | object) => {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const orders = await Order.find({
    restaurant: restaurantId,
    createdAt: { $gte: since },
  }).select("status rejection acceptedAt");

  let decided = 0;
  let accepted = 0;
  let rejected = 0;

  for (const o of orders) {
    const wasRejected = Boolean((o as any).rejection?.rejectedAt);
    const wasAccepted = Boolean((o as any).acceptedAt) || ["received", "preparing", "readyForPickup", "seen", "inProgress", "outForDelivery", "paid", "delivered"].includes(o.status || "");
    if (!wasRejected && !wasAccepted) continue;
    decided += 1;
    if (wasRejected) rejected += 1;
    else if (wasAccepted) accepted += 1;
  }

  const acceptRate = decided === 0 ? 1 : round4(accepted / decided);
  const rejectionRate = decided === 0 ? 0 : round4(rejected / decided);

  // Rolling average prep: acceptedAt → readyForPickup/shopConfirmedAt from statusHistory is heavy;
  // use ready stamps when present.
  const prepSamples = await Order.find({
    restaurant: restaurantId,
    acceptedAt: { $ne: null },
    shopConfirmedAt: { $ne: null },
    createdAt: { $gte: since },
  })
    .select("acceptedAt shopConfirmedAt")
    .limit(100);

  let avgPrepMinutes: number | undefined;
  if (prepSamples.length > 0) {
    const mins = prepSamples
      .map((o: any) => {
        const a = new Date(o.acceptedAt).getTime();
        const b = new Date(o.shopConfirmedAt).getTime();
        return (b - a) / 60000;
      })
      .filter((m) => m > 0 && m < 24 * 60);
    if (mins.length) {
      avgPrepMinutes = Math.round(mins.reduce((s, m) => s + m, 0) / mins.length);
    }
  }

  const update: Record<string, number> = { acceptRate, rejectionRate };
  if (avgPrepMinutes != null) update.avgPrepMinutes = avgPrepMinutes;

  await Restaurant.findByIdAndUpdate(restaurantId, { $set: update });
  return { acceptRate, rejectionRate, avgPrepMinutes, decided };
};
