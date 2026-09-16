import { resolveServiceFeeConfig } from "./serviceFees";

/** MoMo agent fee from Settings (pct / floor / cap). Server is the authority. */
export const quoteMomoFeeGhs = async (amount: number): Promise<number> => {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const cfg = await resolveServiceFeeConfig();
  const pct = cfg.momoFeePct / 100;
  return Math.min(
    cfg.momoFeeCapGhs,
    Math.max(cfg.momoFeeFloorGhs, Math.round(n * pct * 100) / 100)
  );
};

/** Sync helper for tests — prefer quoteMomoFeeGhs in production paths. */
export const quoteMomoFeeGhsSync = (
  amount: number,
  pct = 3,
  floor = 1,
  cap = 20
): number => {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(cap, Math.max(floor, Math.round(n * (pct / 100) * 100) / 100));
};

export const isCashOutType = (type: string) => type === "withdraw" || type === "cashout";
export const isCashInType = (type: string) => type === "deposit" || type === "cashin";

/** UI names Telecel / AT; older rows may still say Vodafone / AirtelTigo. */
export const normalizeMomoNetwork = (network: string): "MTN" | "Telecel" | "AT" | "Other" => {
  const n = String(network || "").trim();
  if (n === "MTN") return "MTN";
  if (n === "Telecel" || n === "Vodafone") return "Telecel";
  if (n === "AT" || n === "AirtelTigo") return "AT";
  return "Other";
};
