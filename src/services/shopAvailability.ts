type MenuItemAvailability = { soldOut?: boolean | null; soldOutUntil?: Date | string | null };

type ShopAvailability = {
  verified?: boolean | null;
  disabled?: boolean | null;
  isOpen?: boolean | null;
};

/** Sold out, unless the "until" time has already passed. */
export const isSoldOut = (item: MenuItemAvailability, now = new Date()): boolean => {
  if (!item.soldOut) return false;
  return !(item.soldOutUntil && new Date(item.soldOutUntil) <= now);
};

/** Why a shop can't take a new order right now, or null when it can. */
export const shopUnavailableReason = (shop: ShopAvailability): string | null => {
  if (shop.disabled || !shop.verified) return "This shop isn't taking orders on Ago right now.";
  if (shop.isOpen === false) return "This shop is closed right now. Try again when it opens.";
  return null;
};
