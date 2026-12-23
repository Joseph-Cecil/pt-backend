type StoredMenuItem = {
  _id: unknown;
  name?: string | null;
  soldOut?: boolean | null;
  soldOutUntil?: Date | string | null;
  soldCount30d?: number | null;
};

const nameKey = (name: unknown) => String(name ?? "").trim().toLowerCase();

const futureDate = (value: unknown, now: Date): Date | null => {
  if (!value) return null;
  const date = new Date(value as string);
  return Number.isFinite(date.getTime()) && date > now ? date : null;
};

/**
 * Menu rows from the shop's form, as plain fields ready to store.
 *
 * Saving used to give every item a new id, which emptied customers' carts and
 * broke scheduled orders. An item now keeps its id when the form sends it, or
 * when its name matches. Ids that aren't on this shop's menu are ignored.
 */
export const sanitizeMenuItems = (
  raw: unknown,
  existing: ArrayLike<StoredMenuItem> = [],
  now = new Date()
) => {
  if (!Array.isArray(raw)) return [];
  const stored = Array.from(existing);
  const byId = new Map(stored.map((i) => [String(i._id), i]));
  const sentIds = new Set(raw.map((i: any) => String(i?._id ?? "")));
  const used = new Set<string>();

  const findStored = (item: any): StoredMenuItem | undefined => {
    const sent = byId.get(String(item?._id ?? ""));
    if (sent && !used.has(String(sent._id))) return sent;
    const key = nameKey(item?.name);
    return stored.find((i) => {
      const id = String(i._id);
      return key && nameKey(i.name) === key && !used.has(id) && !sentIds.has(id);
    });
  };

  return raw.map((item: any) => {
    const previous = findStored(item);
    if (previous) used.add(String(previous._id));
    const soldOut = item?.soldOut === true || item?.soldOut === "true";
    return {
      ...(previous ? { _id: previous._id, soldCount30d: previous.soldCount30d ?? 0 } : {}),
      name: item?.name,
      price: item?.price,
      imageUrl: typeof item?.imageUrl === "string" ? item.imageUrl : "",
      description: typeof item?.description === "string" ? item.description : "",
      soldOut,
      soldOutUntil: soldOut
        ? futureDate(item?.soldOutUntil, now) ?? futureDate(previous?.soldOutUntil, now)
        : null,
      category: typeof item?.category === "string" ? item.category : "",
    };
  });
};
