/**
 * Bin / garbage collection fees (₵5–30 band).
 * Server is source of truth — keep frontend display in sync via GET /api/bin/quote.
 */
export const BIN_FEE_MIN_GHS = 5;
export const BIN_FEE_MAX_GHS = 30;

export type BinLoadType = "bags" | "full_skip";

export type BinQuoteInput = {
  loadType: BinLoadType;
  bagCount?: number;
  /** Same-day / urgent window adds a small surcharge. */
  window?: "morning" | "afternoon" | "evening" | "missed_us";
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

  if (input.window === "missed_us") fee += 3;
  else if (input.window === "evening") fee += 2;

  return Math.min(BIN_FEE_MAX_GHS, Math.max(BIN_FEE_MIN_GHS, fee));
};
