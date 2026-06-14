// Valid status values (must match the Order schema enum)
export const VALID_ORDER_STATUSES = [
  "pending", "placed", "received", "preparing", "readyForPickup",
  "seen", "inProgress", "outForDelivery", "paid", "delivered",
] as const;

export type OrderStatus = typeof VALID_ORDER_STATUSES[number];

// Statuses the shop owner is permitted to transition to
const SHOP_TRANSITIONS: Record<string, string[]> = {
  pending:        ["received"],
  placed:         ["received"],
  received:       ["preparing"],
  preparing:      ["readyForPickup"],
  readyForPickup: [],
  seen:           [],
  inProgress:     [],
  outForDelivery: [],
  paid:           [],
  delivered:      [],
};

// Statuses delivery personnel are permitted to transition to
const DELIVERY_TRANSITIONS: Record<string, string[]> = {
  pending:        ["seen"],
  placed:         ["seen"],
  received:       ["seen"],
  preparing:      ["seen"],
  readyForPickup: ["seen"],
  seen:           ["inProgress", "outForDelivery"],
  inProgress:     ["outForDelivery"],
  outForDelivery: ["paid"],
  paid:           ["delivered"],
  delivered:      [],
};

export const isValidStatus = (status: string): status is OrderStatus =>
  (VALID_ORDER_STATUSES as readonly string[]).includes(status);

export const canShopTransition = (from: string, to: string): boolean =>
  (SHOP_TRANSITIONS[from] ?? []).includes(to);

export const canDeliveryTransition = (from: string, to: string): boolean =>
  (DELIVERY_TRANSITIONS[from] ?? []).includes(to);
