import User from "../models/user";
import { safeCaseInsensitiveRegex } from "../utils/regex";
import { sendNewOrderNotifications } from "../utils/orderNotifications";
import { NotServiceableError, quoteDeliveryFeeGhs } from "../utils/deliveryFees";
import { findAreaByIdOrSlugOrName } from "./geo";

type PlacementArea = { _id: unknown; cluster?: unknown };

export const PICK_SERVED_AREA_MESSAGE =
  "Pick a delivery area we serve. Search is closed until an area is chosen.";

/** Where an order goes from and to, and today's delivery fee for that trip. */
export const resolveDelivery = async (restaurant: any, areaRef: unknown) => {
  const deliverTo = await findAreaByIdOrSlugOrName(areaRef ? String(areaRef) : undefined);
  const sellerArea = await findAreaByIdOrSlugOrName(
    restaurant.areaId ? String(restaurant.areaId) : restaurant.areaName
  );
  if (!deliverTo || !sellerArea) return { error: PICK_SERVED_AREA_MESSAGE } as const;
  if (String(deliverTo.cluster) !== String(sellerArea.cluster)) {
    return { error: "That drop-off is not serviceable from this shop" } as const;
  }
  try {
    const deliveryFee = await quoteDeliveryFeeGhs(sellerArea.slug, deliverTo.slug);
    return { deliverTo, sellerArea, deliveryFee } as const;
  } catch (err) {
    if (err instanceof NotServiceableError) return { error: err.message } as const;
    throw err;
  }
};

/**
 * Prefer an ONLINE rider whose home area is the seller's or the customer's,
 * then anyone rostered on the cluster — not a random rider in the whole
 * country, and never someone who is offline (they would never see it in
 * Offers). If nobody is online, the order stays unassigned and appears in
 * Offers for whoever comes online first.
 */
const assignNearbyRider = async (
  order: any,
  areas: { sellerArea: PlacementArea; deliverTo: PlacementArea }
) => {
  const online = { role: "delivery", isOnline: true };
  let rider = await User.findOne({
    ...online,
    $or: [
      { homeAreaId: areas.sellerArea._id },
      { homeAreaId: areas.deliverTo._id },
      { clusterId: areas.deliverTo.cluster },
    ],
  });

  const areaName = order.deliveryDetails?.areaName;
  if (!rider && areaName) {
    rider = await User.findOne({ ...online, areaName: safeCaseInsensitiveRegex(areaName) });
  }
  if (!rider) {
    const anyOnline = await User.find(online);
    rider = anyOnline[Math.floor(Math.random() * anyOnline.length)] ?? null;
  }

  if (!rider) {
    console.log("⚠️ No rider online — order left unassigned for Offers");
    return;
  }
  order.deliveryPersonnel = rider._id;
  await order.save();
  console.log(`✅ Order auto-assigned to ${rider.email || rider.name}`);
};

/** Everything that follows a saved shop order: find a rider, then tell everyone. */
export const finishPlacingOrder = async (
  order: any,
  restaurant: any,
  areas: { sellerArea: PlacementArea; deliverTo: PlacementArea }
) => {
  try {
    await assignNearbyRider(order, areas);
  } catch (err) {
    console.log("❌ Auto-assign failed", err);
  }

  // Not awaited: slow email or push must not hold up the customer.
  sendNewOrderNotifications(order, restaurant).catch((e) =>
    console.error("❌ Failed to send new order notifications", e)
  );
};
