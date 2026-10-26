import User from "../models/user";
import Restaurant from "../models/restaurant";
import { toE164Gh } from "../utils/phone";
import { enqueueWhatsApp } from "./whatsappOutbound";
import { logger } from "../utils/logger";
import {
  adminStatusPreview,
  newOrderStaffPreview,
  staffStatusPreview,
  templateForAdminStatus,
  templateForNewOrderStaff,
  templateForStaffStatus,
} from "./whatsappPreview";

export const resolveUserE164 = (user: {
  whatsappNumber?: string | null;
  phoneNumber?: string | null;
} | null | undefined): string | null => {
  if (!user) return null;
  const raw = user.whatsappNumber || user.phoneNumber;
  if (!raw) return null;
  return toE164Gh(String(raw));
};

export const listSuperadminE164s = async (): Promise<string[]> => {
  const admins = await User.find({ role: "superadmin" }).select(
    "whatsappNumber phoneNumber"
  );
  const out = new Set<string>();
  for (const admin of admins) {
    const e164 = resolveUserE164(admin);
    if (e164) out.add(e164);
  }
  return Array.from(out);
};

const enqueueStaffTemplate = async (args: {
  toE164: string;
  templateName: string;
  bodyParams: string[];
  previewText: string;
  relatedOrderId?: string;
  relatedKind?: "shop" | "static" | "momo";
}) => {
  await enqueueWhatsApp({
    toE164: args.toE164,
    templateName: args.templateName,
    bodyParams: args.bodyParams,
    previewText: args.previewText,
    relatedOrderId: args.relatedOrderId,
    relatedKind: args.relatedKind || "shop",
  });
};

/** New restaurant order → vendor, assigned rider, all superadmins. */
export const notifyNewRestaurantOrderWhatsApp = async (
  order: any,
  restaurant: any
) => {
  try {
    const code = String(order._id).slice(-6).toUpperCase();
    const shopName = restaurant.restaurantName || "Shop";
    const itemCount = String(order.cartItems?.length || 0);
    const total = Number(order.totalAmount ?? 0).toFixed(2);
    const area = order.deliveryDetails?.areaName || "—";
    const orderId = String(order._id);

    const restaurantDoc = await Restaurant.findById(restaurant._id || restaurant)
      .populate("user")
      .lean();
    const shopUser = (restaurantDoc as any)?.user;

    const vendorE164 =
      resolveUserE164(shopUser) ||
      (restaurantDoc?.phoneNumber
        ? toE164Gh(String(restaurantDoc.phoneNumber))
        : null);

    if (vendorE164) {
      await enqueueStaffTemplate({
        toE164: vendorE164,
        templateName: templateForNewOrderStaff("vendor"),
        bodyParams: [code, shopName, itemCount, total],
        previewText: newOrderStaffPreview("vendor", {
          code,
          shopName,
          itemCount,
          total,
          area,
        }),
        relatedOrderId: orderId,
      });
    }

    if (order.deliveryPersonnel) {
      const rider = await User.findById(order.deliveryPersonnel).select(
        "whatsappNumber phoneNumber name"
      );
      const riderE164 = resolveUserE164(rider);
      if (riderE164) {
        await enqueueStaffTemplate({
          toE164: riderE164,
          templateName: templateForNewOrderStaff("rider"),
          bodyParams: [code, shopName, area],
          previewText: newOrderStaffPreview("rider", {
            code,
            shopName,
            itemCount,
            total,
            area,
          }),
          relatedOrderId: orderId,
        });
      }
    }

    for (const adminE164 of await listSuperadminE164s()) {
      await enqueueStaffTemplate({
        toE164: adminE164,
        templateName: templateForNewOrderStaff("admin"),
        bodyParams: [code, shopName, total],
        previewText: newOrderStaffPreview("admin", {
          code,
          shopName,
          itemCount,
          total,
          area,
        }),
        relatedOrderId: orderId,
      });
    }
  } catch (err) {
    logger.error({ err }, "notifyNewRestaurantOrderWhatsApp failed");
  }
};

/** Mirror status updates to vendor, rider, and superadmins on WhatsApp. */
export const notifyStaffOrderStatusWhatsApp = async (
  order: any,
  status: string,
  orderType: "restaurant_order" | "static_order" | "momo_request" = "restaurant_order"
) => {
  try {
    const template = templateForStaffStatus(status);
    if (!template) return;

    const code =
      order.trackingId || String(order._id).slice(-6).toUpperCase();
    const orderId = String(order._id);
    const kind =
      orderType === "static_order"
        ? "static"
        : orderType === "momo_request"
          ? "momo"
          : "shop";

    const recipients: Array<{ e164: string; role: "vendor" | "rider" | "admin" }> =
      [];

    if (orderType === "restaurant_order" && order.restaurant) {
      const restaurant = await Restaurant.findById(order.restaurant)
        .populate("user")
        .lean();
      const shopUser = (restaurant as any)?.user;
      const vendorE164 =
        resolveUserE164(shopUser) ||
        (restaurant?.phoneNumber
          ? toE164Gh(String(restaurant.phoneNumber))
          : null);
      if (vendorE164) recipients.push({ e164: vendorE164, role: "vendor" });
    }

    if (order.deliveryPersonnel) {
      const rider = await User.findById(order.deliveryPersonnel).select(
        "whatsappNumber phoneNumber"
      );
      const riderE164 = resolveUserE164(rider);
      if (riderE164) recipients.push({ e164: riderE164, role: "rider" });
    }

    for (const adminE164 of await listSuperadminE164s()) {
      recipients.push({ e164: adminE164, role: "admin" });
    }

    const seen = new Set<string>();
    for (const { e164, role } of recipients) {
      if (seen.has(e164)) continue;
      seen.add(e164);

      const preview =
        role === "admin"
          ? adminStatusPreview(status, code, orderType)
          : staffStatusPreview(role, status, code);

      await enqueueStaffTemplate({
        toE164: e164,
        templateName:
          role === "admin" ? templateForAdminStatus(status) : template,
        bodyParams: [code, statusLabel(status)],
        previewText: preview,
        relatedOrderId: orderId,
        relatedKind: kind,
      });
    }
  } catch (err) {
    logger.error({ err }, "notifyStaffOrderStatusWhatsApp failed");
  }
};

/** Static / MoMo new job alerts for rider + superadmin. */
export const notifyNewServiceJobWhatsApp = async (
  order: any,
  kind: "static" | "momo"
) => {
  try {
    const code =
      order.trackingId || String(order._id).slice(-6).toUpperCase();
    const orderId = String(order._id);
    const summary =
      kind === "momo"
        ? `${String(order.type || "momo").toUpperCase()} ${order.network || ""} ₵${Number(order.amount ?? 0).toFixed(2)}`
        : `${order.name || "Customer"} → ${order.deliveryLocation || "—"}`;

    if (order.deliveryPersonnel) {
      const rider = await User.findById(order.deliveryPersonnel).select(
        "whatsappNumber phoneNumber"
      );
      const riderE164 = resolveUserE164(rider);
      if (riderE164) {
        await enqueueStaffTemplate({
          toE164: riderE164,
          templateName: templateForNewOrderStaff("rider"),
          bodyParams: [code, kind === "momo" ? "MoMo" : "Static", summary],
          previewText: newOrderStaffPreview("rider", {
            code,
            shopName: kind === "momo" ? "MoMo" : "Static",
            itemCount: "1",
            total: kind === "momo" ? String(order.amount ?? 0) : "—",
            area: summary,
          }),
          relatedOrderId: orderId,
          relatedKind: kind,
        });
      }
    }

    for (const adminE164 of await listSuperadminE164s()) {
      await enqueueStaffTemplate({
        toE164: adminE164,
        templateName: templateForNewOrderStaff("admin"),
        bodyParams: [code, kind === "momo" ? "MoMo" : "Static", summary],
        previewText: newOrderStaffPreview("admin", {
          code,
          shopName: kind === "momo" ? "MoMo" : "Static",
          itemCount: "1",
          total: kind === "momo" ? String(order.amount ?? 0) : "—",
          area: summary,
        }),
        relatedOrderId: orderId,
        relatedKind: kind,
      });
    }
  } catch (err) {
    logger.error({ err }, "notifyNewServiceJobWhatsApp failed");
  }
};

const statusLabel = (status: string) => {
  const map: Record<string, string> = {
    received: "accepted",
    preparing: "preparing",
    readyForPickup: "ready for pickup",
    seen: "rider at shop",
    inProgress: "in progress",
    outForDelivery: "out for delivery",
    paid: "paid",
    delivered: "delivered",
    cancelled: "cancelled",
    rejected: "rejected",
    assigned: "assigned",
    completed: "completed",
  };
  return map[status] || status;
};
