import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import GasOrder from "../models/gasOrder";
import WellnessOrder from "../models/wellnessOrder";

export type InboxKind = "shop" | "static" | "momo" | "gas" | "wellness";

export type InboxLineItem = {
  name: string;
  quantity: number;
  price?: number;
  note?: string;
  menuItemId?: string;
  isCustom?: boolean;
};

export type InboxJob = {
  kind: InboxKind;
  id: string;
  status: string;
  title: string;
  subtitle: string;
  amountGhs?: number;
  createdAt?: string;
  timestamps?: Record<string, string | undefined>;
  /** Wellness never includes item names for the rider. */
  redacted?: boolean;
  /** Shop order still waiting on custom-item price confirmation. */
  awaitingPriceConfirmation?: boolean;
  /** Cloudinary URL — playable as many times as needed. */
  voiceNoteUrl?: string | null;
  /** What to buy / pick up */
  items?: InboxLineItem[];
  /** Customer delivery destination */
  delivery?: {
    name?: string;
    phone?: string;
    area?: string;
    street?: string;
    house?: string;
    address?: string;
    notes?: string;
  };
  /** Money breakdown for the rider */
  pricing?: {
    itemsGhs?: number;
    deliveryFeeGhs?: number;
    tipGhs?: number;
    serviceFeeGhs?: number;
    grandTotalGhs?: number;
    quoteTotalGhs?: number;
  };
  /** Shop pickup info */
  shop?: {
    name?: string;
    area?: string;
    location?: string;
    phone?: string;
  };
  trackingId?: string;
};

const iso = (d: any) => (d ? new Date(d).toISOString() : undefined);

const DONE = new Set(["delivered", "paid", "cancelled", "rejected"]);

export const isActiveInboxStatus = (status: string) => !DONE.has(status);

/** Unified rider inbox across all five job lines. */
export const buildRiderInbox = async (riderId: string): Promise<InboxJob[]> => {
  const [shops, statics, momos, gas, wellness] = await Promise.all([
    Order.find({ deliveryPersonnel: riderId })
      .populate("restaurant", "restaurantName areaName location phoneNumber")
      .populate("user", "name phoneNumber")
      .sort({ updatedAt: -1 })
      .limit(40),
    StaticOrder.find({ deliveryPersonnel: riderId }).sort({ updatedAt: -1 }).limit(40),
    MobileMoneyRequest.find({ deliveryPersonnel: riderId }).sort({ updatedAt: -1 }).limit(40),
    GasOrder.find({ deliveryPersonnel: riderId }).sort({ updatedAt: -1 }).limit(40),
    WellnessOrder.find({ deliveryPersonnel: riderId }).sort({ updatedAt: -1 }).limit(40),
  ]);

  const jobs: InboxJob[] = [];

  for (const o of shops) {
    const rest = o.restaurant as any;
    const dd = o.deliveryDetails as any;
    jobs.push({
      kind: "shop",
      id: String(o._id),
      status: o.status || "pending",
      title: rest?.restaurantName || "Shop order",
      subtitle: `${dd?.areaName || ""} · ${dd?.phoneNumber || ""}`.trim(),
      amountGhs: Number(o.grandTotal || o.totalAmount) || undefined,
      createdAt: iso((o as any).createdAt),
      timestamps: {
        acceptedAt: iso((o as any).acceptedAt),
        arrivedAtShopAt: iso((o as any).arrivedAtShopAt),
        pickedUpAt: iso((o as any).pickedUpAt),
        arrivedAtCustomerAt: iso((o as any).arrivedAtCustomerAt),
        deliveredAt: iso((o as any).deliveredAt),
      },
      items: (o.cartItems || []).map((c: any) => ({
        name: c.name,
        quantity: c.quantity,
        price: c.price,
        menuItemId: c.menuItemId,
        isCustom: Boolean(c.isCustom),
        note: c.isCustom ? "Custom — confirm price with shop" : undefined,
      })),
      awaitingPriceConfirmation: Boolean((o as any).awaitingPriceConfirmation),
      delivery: {
        name: dd?.name,
        phone: dd?.phoneNumber,
        area: dd?.areaName,
        street: dd?.streetName,
        house: dd?.houseNumber,
        address: [dd?.houseNumber, dd?.streetName, dd?.areaName].filter(Boolean).join(", "),
      },
      pricing: {
        itemsGhs: Number(o.totalAmount) || 0,
        deliveryFeeGhs: Number(o.deliveryFee) || 0,
        tipGhs: Number((o as any).tipGhs) || 0,
        serviceFeeGhs: Number(o.serviceFee) || 0,
        grandTotalGhs: Number(o.grandTotal || o.totalAmount) || 0,
      },
      shop: {
        name: rest?.restaurantName,
        area: rest?.areaName,
        location: rest?.location,
        phone: rest?.phoneNumber,
      },
    });
  }

  for (const o of statics) {
    const q = (o as any).quote || {};
    jobs.push({
      kind: "static",
      id: String(o._id),
      status: (o as any).status || "pending",
      title: "Send a rider",
      subtitle: String(
        (o as any).staticOrder || (o as any).requestText || (o as any).trackingId || ""
      ).slice(0, 120),
      amountGhs: Number(q.totalGhs) || undefined,
      createdAt: iso((o as any).createdAt),
      voiceNoteUrl: (o as any).voiceNoteUrl || null,
      trackingId: (o as any).trackingId,
      items: [
        {
          name: String((o as any).staticOrder || "Errand"),
          quantity: 1,
          note: (o as any).additionalInfo || undefined,
        },
      ],
      delivery: {
        name: (o as any).name,
        phone: (o as any).phoneNumber,
        address: (o as any).deliveryLocation,
        notes: (o as any).additionalInfo,
      },
      pricing: {
        itemsGhs: Number(q.goodsEstimateGhs) || undefined,
        deliveryFeeGhs: Number(q.deliveryFeeGhs) || undefined,
        serviceFeeGhs: Number(q.shoppingFeeGhs) || undefined,
        quoteTotalGhs: Number(q.totalGhs) || undefined,
        grandTotalGhs: Number(q.totalGhs) || undefined,
      },
      shop: (o as any).location
        ? { location: (o as any).location, name: "Buy from" }
        : undefined,
    });
  }

  for (const o of momos) {
    jobs.push({
      kind: "momo",
      id: String(o._id),
      status: (o as any).status || "pending",
      title: `MoMo ${(o as any).type || "run"}`,
      subtitle: `${(o as any).network || ""} · ${(o as any).phoneNumber || ""}`.trim(),
      amountGhs: Number((o as any).amount) || undefined,
      createdAt: iso((o as any).createdAt),
      delivery: {
        phone: (o as any).phoneNumber,
        name: (o as any).accountName,
        notes: (o as any).type,
      },
      pricing: {
        grandTotalGhs: Number((o as any).amount) || undefined,
      },
    });
  }

  for (const o of gas) {
    jobs.push({
      kind: "gas",
      id: String(o._id),
      status: o.status,
      title: "Gas refill",
      subtitle: o.deliveryAddress,
      amountGhs: o.totalAmount,
      createdAt: iso(o.createdAt),
      trackingId: o.trackingId,
      items: (o.items || []).map((it: any) => ({
        name: `${it.size}${it.exchangeCylinder ? " (exchange)" : ""}`,
        quantity: it.quantity,
        price: it.subtotal,
        note:
          it.fillAmountGhs != null
            ? `Fill ₵${Number(it.fillAmountGhs).toFixed(2)}`
            : it.brandPreference || undefined,
      })),
      delivery: {
        phone: o.phoneNumber,
        address: o.deliveryAddress,
        notes: o.notes,
      },
      pricing: {
        itemsGhs: o.subtotal,
        deliveryFeeGhs: o.deliveryFee,
        grandTotalGhs: o.totalAmount,
      },
    });
  }

  for (const o of wellness) {
    jobs.push({
      kind: "wellness",
      id: String(o._id),
      status: o.status,
      title: "Wellness (sealed bag)",
      subtitle: o.deliveryAddress,
      amountGhs: o.totalAmount,
      createdAt: iso(o.createdAt),
      redacted: true,
      items: [{ name: "Sealed wellness package", quantity: 1, note: "Do not open" }],
      delivery: {
        phone: (o as any).phoneNumber,
        address: o.deliveryAddress,
      },
      pricing: {
        grandTotalGhs: o.totalAmount,
      },
    });
  }

  jobs.sort((a, b) => {
    const activeA = isActiveInboxStatus(a.status) ? 1 : 0;
    const activeB = isActiveInboxStatus(b.status) ? 1 : 0;
    if (activeA !== activeB) return activeB - activeA;
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });

  return jobs;
};

/** Claimable shop jobs: unassigned, plus any order still awaiting custom-item
 * price confirmation — any rider may claim those to unblock them. */
export const listAvailableShopJobs = async (limit = 30) => {
  return Order.find({
    $or: [
      { deliveryPersonnel: null },
      { deliveryPersonnel: { $exists: false } },
      { awaitingPriceConfirmation: true },
    ],
    status: { $in: ["readyForPickup", "received", "preparing", "placed", "pending"] },
    "rejection.rejectedAt": { $exists: false },
  })
    .populate("restaurant", "restaurantName areaName location phoneNumber")
    .populate("deliveryPersonnel", "_id name")
    .select(
      "status cartItems deliveryDetails totalAmount deliveryFee grandTotal tipGhs restaurant createdAt awaitingPriceConfirmation deliveryPersonnel"
    )
    .sort({ updatedAt: 1 })
    .limit(limit);
};

export const listAvailableStaticJobs = async (limit = 20) => {
  return StaticOrder.find({
    $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
    status: { $in: ["pending", "seen"] },
  })
    .sort({ updatedAt: 1 })
    .limit(limit);
};

export const listAvailableGasJobs = async (limit = 20) => {
  return GasOrder.find({
    $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
    status: { $in: ["pending", "processing"] },
  })
    .sort({ createdAt: 1 })
    .limit(limit);
};

export const listAvailableWellnessJobs = async (limit = 20) => {
  return WellnessOrder.find({
    $or: [{ deliveryPersonnel: null }, { deliveryPersonnel: { $exists: false } }],
    status: { $in: ["pending", "processing", "packaging"] },
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select("-items -notes -customRequest");
};
