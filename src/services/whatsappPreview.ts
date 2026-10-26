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
    inProgress: `Rider picked up #${orderCode}`,
    outForDelivery: `Rider dey come with #${orderCode}`,
    paid: `Payment noted for #${orderCode}`,
    delivered: `Order #${orderCode} delivered. Amee!`,
  };
  return map[status] || `Order #${orderCode} → ${status}`;
};

export const templateForShopStatus = (status: string): string | null => {
  if (status === "received") return "ago_order_accepted";
  if (status === "preparing") return "ago_order_preparing";
  if (status === "readyForPickup") return "ago_order_ready";
  if (["seen", "inProgress"].includes(status)) return "ago_rider_assigned";
  if (status === "outForDelivery") return "ago_on_the_road";
  if (status === "delivered") return "ago_delivered";
  if (status === "paid") return "ago_order_paid";
  return null;
};

export const templateForNewOrderStaff = (
  role: "vendor" | "rider" | "admin"
): string => {
  if (role === "vendor") return "ago_vendor_new_order";
  if (role === "rider") return "ago_rider_new_order";
  return "ago_admin_new_order";
};

export const templateForStaffStatus = (status: string): string | null => {
  const tracked = [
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
    "assigned",
    "completed",
    "in_progress",
  ];
  return tracked.includes(status) ? "ago_staff_order_update" : null;
};

export const templateForAdminStatus = (_status: string): string =>
  "ago_admin_order_update";

export const newOrderStaffPreview = (
  role: "vendor" | "rider" | "admin",
  opts: {
    code: string;
    shopName: string;
    itemCount: string;
    total: string;
    area: string;
  }
) => {
  const { code, shopName, itemCount, total, area } = opts;
  if (role === "vendor") {
    return `New order #${code} — ${itemCount} items, GH₵${total}. Reply A ${code} accept, R ${code} reject, C ${code} cooking, K ${code} ready.`;
  }
  if (role === "rider") {
    return `Delivery #${code} from ${shopName} to ${area}. Reply S ${code} at shop, O ${code} out, P ${code} paid, D ${code} delivered.`;
  }
  return `New order #${code} — ${shopName} — GH₵${total} → ${area}`;
};

export const staffStatusPreview = (
  role: "vendor" | "rider",
  status: string,
  code: string
) => {
  const label = status.replace(/([A-Z])/g, " $1").toLowerCase();
  return `${role === "vendor" ? "Shop" : "Delivery"} update: #${code} is ${label}`;
};

export const adminStatusPreview = (
  status: string,
  code: string,
  orderType: string
) => {
  const kind =
    orderType === "momo_request"
      ? "MoMo"
      : orderType === "static_order"
        ? "Static"
        : "Shop";
  return `[${kind}] Order #${code} → ${status}`;
};
