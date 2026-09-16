/** Monday 00:00:00.000 local → Sunday 23:59:59.999 local. Shared by admin and riders. */
export const getMondaySundayRange = (now = new Date()): { start: Date; end: Date } => {
  const start = new Date(now);
  const day = start.getDay();
  const diffToMonday = (day === 0 ? -6 : 1) - day;
  start.setDate(start.getDate() + diffToMonday);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { start, end };
};

export const isAssignedTo = (personnelId: unknown, userId: string): boolean => {
  if (personnelId == null || personnelId === "") return false;
  const id =
    typeof personnelId === "object" && personnelId !== null && "_id" in (personnelId as object)
      ? String((personnelId as { _id: unknown })._id)
      : String(personnelId);
  return id === String(userId);
};

export const PAID_AMOUNT_TOLERANCE_GHS = 0.5;

export const paidAmountAllowed = (
  grandTotal: number | undefined | null,
  paidAmount: number
): boolean => {
  const expected = typeof grandTotal === "number" && Number.isFinite(grandTotal) ? grandTotal : 0;
  return Math.abs(paidAmount - expected) <= PAID_AMOUNT_TOLERANCE_GHS;
};

export const MOMO_TRANSITIONS: Record<string, string[]> = {
  pending: ["assigned", "cancelled"],
  assigned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const canMomoTransition = (from: string, to: string): boolean =>
  (MOMO_TRANSITIONS[from] ?? []).includes(to);

export const STATIC_ORDER_STATUSES = [
  "pending",
  "seen",
  "outForDelivery",
  "paid",
  "delivered",
  "cancelled",
] as const;

export type StaticOrderStatus = (typeof STATIC_ORDER_STATUSES)[number];

export const STATIC_TRANSITIONS: Record<string, string[]> = {
  pending: ["seen", "cancelled"],
  seen: ["outForDelivery", "cancelled"],
  outForDelivery: ["paid", "cancelled"],
  paid: ["delivered"],
  delivered: [],
  cancelled: [],
};

export const isStaticOrderStatus = (status: string): status is StaticOrderStatus =>
  (STATIC_ORDER_STATUSES as readonly string[]).includes(status);

export const canStaticTransition = (from: string, to: string): boolean =>
  (STATIC_TRANSITIONS[from] ?? []).includes(to);

/** Only a real JWT (three dotted segments) is sent as Bearer. Cookie sessions use a sentinel. */
export const isJwtToken = (token: string | null | undefined): boolean =>
  typeof token === "string" && token.split(".").length === 3;
