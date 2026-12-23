import { isSoldOut } from "./shopAvailability";

export const MAX_ITEM_QUANTITY = 100;

export type PricedCartItem = { menuItemId: string; name: string; quantity: number; price: number };

type MenuItem = {
  _id: unknown;
  name?: string | null;
  price?: number | null;
  soldOut?: boolean | null;
  soldOutUntil?: Date | string | null;
};

/**
 * Names and prices always come from the shop's current menu, never the client.
 * Items no longer on the menu are returned in `missing` and left out.
 */
export const priceFromMenu = (
  menuItems: MenuItem[],
  cartItems: Array<{ menuItemId?: unknown; quantity?: unknown }>
): { items: PricedCartItem[]; missing: string[] } => {
  const menu = new Map(menuItems.map((m) => [String(m._id), m]));
  const items: PricedCartItem[] = [];
  const missing: string[] = [];
  for (const c of cartItems) {
    const id = String(c?.menuItemId ?? "");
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

export const cartSubtotal = (items: Array<{ price: number; quantity: number }>): number =>
  Math.round(items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;

/**
 * Split a saved cart into what can be ordered now and what can't, by name.
 * Used when an order is placed later than the items were chosen.
 */
export const availableFromMenu = (
  menuItems: MenuItem[],
  cartItems: Array<{ menuItemId?: unknown; quantity?: unknown; name?: unknown }>
): { items: PricedCartItem[]; leftOut: string[]; onMenu: number } => {
  const menu = new Map(menuItems.map((m) => [String(m._id), m]));
  const leftOut: string[] = [];
  const orderable = cartItems.filter((c) => {
    const menuItem = menu.get(String(c?.menuItemId ?? ""));
    if (menuItem && !isSoldOut(menuItem)) return true;
    leftOut.push(String(menuItem?.name || c?.name || "An item"));
    return false;
  });
  const onMenu = cartItems.filter((c) => menu.has(String(c?.menuItemId ?? ""))).length;
  return { items: priceFromMenu(menuItems, orderable).items, leftOut, onMenu };
};

/** Check and price a cart a customer is submitting now. */
export const priceNewCart = (
  menuItems: MenuItem[],
  cartItems: Array<{ menuItemId?: unknown; quantity?: unknown }>
): { items: PricedCartItem[]; subtotal: number } | { error: string } => {
  const { items, missing } = priceFromMenu(menuItems, cartItems);
  if (missing.length > 0) return { error: "Some items are no longer on this shop's menu" };
  if (
    items.some(
      (i) => !Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > MAX_ITEM_QUANTITY
    )
  ) {
    return { error: "Invalid item quantity" };
  }
  const { leftOut } = availableFromMenu(menuItems, cartItems);
  if (leftOut.length > 0) return { error: `${leftOut[0]} is sold out` };
  return { items, subtotal: cartSubtotal(items) };
};
