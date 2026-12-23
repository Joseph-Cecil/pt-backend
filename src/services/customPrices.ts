type PricedItem = {
  menuItemId?: string | null;
  name?: string | null;
  price?: number | null;
  quantity?: number | null;
  isCustom?: boolean | null;
  priceConfirmed?: boolean | null;
};

const MAX_CONFIRMED_PRICE_GHS = 10000;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the customer owes for a shop order: items, delivery, service and tip. */
export const orderGrandTotal = (parts: {
  items: number;
  deliveryFee?: number | null;
  serviceFee?: number | null;
  tipGhs?: number | null;
}) =>
  round2(
    parts.items +
      Number(parts.deliveryFee || 0) +
      Number(parts.serviceFee || 0) +
      Number(parts.tipGhs || 0)
  );

/**
 * Write the shop's real prices onto the custom items of a cart, in place.
 * The order only stops waiting once every custom item has a real price.
 */
export const applyConfirmedPrices = (
  cartItems: PricedItem[],
  prices: Array<{ menuItemId: string; price: number }>,
  wasWaiting: boolean
): { subtotal: number; stillWaiting: boolean } | { error: string } => {
  const customItems = cartItems.filter((i) => i.isCustom);
  if (customItems.length === 0) return { error: "This order has no custom items" };

  const priceById = new Map(prices.map((p) => [String(p?.menuItemId), Number(p?.price)]));
  const matched = customItems.filter((i) => priceById.has(String(i.menuItemId)));
  if (matched.length === 0) return { error: "Give a price for at least one custom item" };

  for (const item of matched) {
    const price = priceById.get(String(item.menuItemId))!;
    if (!Number.isFinite(price) || price < 0 || price > MAX_CONFIRMED_PRICE_GHS) {
      return { error: `Invalid confirmed price for "${item.name}"` };
    }
  }
  for (const item of matched) {
    item.price = priceById.get(String(item.menuItemId))!;
    item.priceConfirmed = true;
  }

  return {
    subtotal: round2(
      cartItems.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 0), 0)
    ),
    stillWaiting: wasWaiting && customItems.some((i) => !i.priceConfirmed),
  };
};
