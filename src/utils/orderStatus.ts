// Valid status values (must match the Order schema enum)
export const VALID_ORDER_STATUSES = [
  "pending",
  "placed",
  "received",
  "preparing",
  "readyForPickup",
  "seen",
  "inProgress",
  "outForDelivery",
  "paid",
  "delivered",
  "cancelled",
  "rejected",
] as const;

export type OrderStatus = (typeof VALID_ORDER_STATUSES)[number];

export const TERMINAL_ORDER_STATUSES = ["paid", "delivered", "cancelled", "rejected"] as const;

export const isTerminalOrderStatus = (status: string | undefined | null) =>
  Boolean(status && (TERMINAL_ORDER_STATUSES as readonly string[]).includes(status));

// Statuses the shop owner is permitted to transition to
const SHOP_TRANSITIONS: Record<string, string[]> = {
  pending: ["received", "rejected"],
  placed: ["received", "rejected"],
  received: ["preparing"],
  preparing: ["readyForPickup"],
  readyForPickup: [],
  seen: [],
  inProgress: [],
  outForDelivery: [],
  paid: [],
  delivered: [],
  cancelled: [],
  rejected: [],
};

// Statuses delivery personnel are permitted to transition to
const DELIVERY_TRANSITIONS: Record<string, string[]> = {
  pending: ["seen"],
  placed: ["seen"],
  received: ["seen"],
  preparing: ["seen"],
  readyForPickup: ["seen"],
  seen: ["inProgress", "outForDelivery"],
  inProgress: ["outForDelivery"],
  outForDelivery: ["paid"],
  paid: ["delivered"],
  delivered: [],
  cancelled: [],
  rejected: [],
};

export const isValidStatus = (status: string): status is OrderStatus =>
  (VALID_ORDER_STATUSES as readonly string[]).includes(status);

export const canShopTransition = (from: string, to: string): boolean =>
  (SHOP_TRANSITIONS[from] ?? []).includes(to);

export const canDeliveryTransition = (from: string, to: string): boolean =>
  (DELIVERY_TRANSITIONS[from] ?? []).includes(to);

// Superadmin may take any step the shop or rider could take next. Cancelling
// goes through the cancel endpoint so the refund quote is recorded.
export const adminNextStatuses = (from: string): string[] =>
  Array.from(new Set([...(SHOP_TRANSITIONS[from] ?? []), ...(DELIVERY_TRANSITIONS[from] ?? [])]));

export const canAdminTransition = (from: string, to: string): boolean =>
  adminNextStatuses(from).includes(to);
