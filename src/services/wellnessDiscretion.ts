/** Staff lists show wellness totals only. Contents require an audited GET. */
export const redactWellnessForList = (
  order: Record<string, unknown>
): Record<string, unknown> => {
  const items = Array.isArray(order.items) ? order.items : [];
  const { items: _items, customRequest: _custom, notes: _notes, ...rest } = order;
  return {
    ...rest,
    itemCount: items.length,
    hasCustomRequest: Boolean(order.customRequest),
    contentsRedacted: true,
  };
};

export const riderShareOfDeliveryFees = (totalFees: number, sharePct: number) =>
  Math.round(Number(totalFees || 0) * sharePct * 100) / 100;
