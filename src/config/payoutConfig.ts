/**
 * Money constants used by payout aggregation.
 * Customer-facing delivery quotes live in `utils/deliveryFees.ts` (Phase 0 stub: ₵8).
 * Phase 2 will replace the quote with a cluster hop matrix; rider share stays 60% of
 * the *quoted* delivery fee, not of this constant, once that matrix exists.
 */
export const PAYOUT_CONFIG = {
  DELIVERY_SHARE_PCT: 0.6,
  PER_ORDER_BASE_FEE: 8,
  /**
   * Platform take from item sales. Ago does not skim orders — shops receive
   * 100% of item totals (sent to their MoMo). Revenue is the weekly shelf fee.
   */
  VENDOR_COMMISSION_PCT: 0,
  /** Default weekly platform fee (GHS). Admin sets the amount and manually activates/deactivates shops. */
  WEEKLY_SHOP_FEE_GHS: 50,
  MM_SHARE_PCT: 0.6,
  /**
   * Ago's share of the bin booking fee, owed weekly by the collector. Collectors keep the
   * rest plus whatever gate price they charge on arrival (not tracked by Ago).
   */
  BIN_PLATFORM_FEE_PCT: 0.7,
  /** Handlers earn this share of Ago's platform share from their team's jobs, weekly. */
  HANDLER_SHARE_PCT: 0.1,
} as const;
