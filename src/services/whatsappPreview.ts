/**
 * Lock-screen / WhatsApp preview copy must never leak wellness item names.
 */
export const wellnessSafePreview = (opts?: { trackingId?: string }) => {
  const code = opts?.trackingId ? ` ${opts.trackingId}` : "";
  return `Your wellness order${code} update — sealed bag, details in the app.`;
};

export const shopStatusPreview = (status: string, orderCode: string) => {
  const map: Record<string, string> = {
    received: `Shop accepted order #${orderCode}`,
    preparing: `Order #${orderCode} is cooking`,
    readyForPickup: `Order #${orderCode} ready for rider`,
    seen: `Rider at the shop for #${orderCode}`,
    outForDelivery: `Rider dey come with #${orderCode}`,
    paid: `Payment noted for #${orderCode}`,
    delivered: `Order #${orderCode} delivered. Amee!`,
  };
  return map[status] || `Order #${orderCode} → ${status}`;
};

export const templateForShopStatus = (status: string): string | null => {
  if (status === "received") return "ago_order_accepted";
  if (["seen", "inProgress"].includes(status)) return "ago_rider_assigned";
  if (status === "outForDelivery") return "ago_on_the_road";
  if (status === "delivered") return "ago_delivered";
  return null;
};
