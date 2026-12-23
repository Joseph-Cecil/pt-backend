/**
 * Bin / garbage collection booking fees (₵5–30 band).
 * This is Ago's booking fee, split with the collector via binPlatformFeePercentage.
 * The collector's gate price for taking the bin is charged separately on arrival.
 * Server is source of truth — keep frontend display in sync via GET /api/bin/quote.
 */
export const BIN_FEE_MIN_GHS = 5;
export const BIN_FEE_MAX_GHS = 30;

export type BinLoadType = "bags" | "full_skip";

export type BinWindow = "morning" | "afternoon" | "evening";

export type BinQuoteInput = {
  loadType: BinLoadType;
  bagCount?: number;
  /** "missed_us" is accepted from older clients and treated as missedUs. */
  window?: BinWindow | "missed_us";
  /** Municipal truck skipped them — urgent catch-up pickup. */
  missedUs?: boolean;
};

export const quoteBinFeeGhs = (input: BinQuoteInput): number => {
  let fee: number;

  if (input.loadType === "full_skip") {
    fee = 25;
  } else {
    const bags = Math.max(1, Math.min(20, Number(input.bagCount) || 1));
    // 1 bag ₵8 · 2–3 ₵12 · 4–6 ₵18 · 7+ ₵24
    if (bags <= 1) fee = 8;
    else if (bags <= 3) fee = 12;
    else if (bags <= 6) fee = 18;
    else fee = 24;
  }

  if (input.missedUs || input.window === "missed_us") fee += 3;
  if (input.window === "evening") fee += 2;

  return Math.min(BIN_FEE_MAX_GHS, Math.max(BIN_FEE_MIN_GHS, fee));
};

/**
 * Live booking fee: uses the superadmin's flat system-wide `binBookingFeeGhs`
 * from Settings when set, otherwise falls back to the tiered default above.
 */
export const resolveBinFeeGhs = async (input: BinQuoteInput): Promise<number> => {
  try {
    // Lazy import keeps quoteBinFeeGhs unit tests free of mongoose setup.
    const { default: Settings } = await import("../models/settings");
    const doc = await Settings.findOne().select("binBookingFeeGhs").lean();
    const override = (doc as { binBookingFeeGhs?: unknown } | null)?.binBookingFeeGhs;
    if (typeof override === "number" && Number.isFinite(override) && override >= 0) {
      return Math.round(override * 100) / 100;
    }
  } catch {
    // Fall back to default tiered pricing if Settings lookup fails
  }
  return quoteBinFeeGhs(input);
};
