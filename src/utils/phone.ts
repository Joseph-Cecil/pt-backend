/** Ghana E.164 helpers. Identity is a WhatsApp number, not email. */

export const GH_COUNTRY_CODE = "233";

const strip = (raw: string) => raw.replace(/[^\d+]/g, "");

/**
 * Normalise a Ghana mobile number to +233XXXXXXXXX.
 * Accepts 0XXXXXXXXX, XXXXXXXXX, 233XXXXXXXXX, +233XXXXXXXXX.
 */
export const toE164Gh = (raw: string): string | null => {
  if (!raw || typeof raw !== "string") return null;
  let digits = strip(raw.trim());
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (digits.startsWith("0") && digits.length === 10) {
    digits = GH_COUNTRY_CODE + digits.slice(1);
  } else if (digits.length === 9 && !digits.startsWith("233")) {
    digits = GH_COUNTRY_CODE + digits;
  }

  if (!/^233\d{9}$/.test(digits)) return null;
  return `+${digits}`;
};

/** 0XXXXXXXXX — common local display / legacy `phoneNumber` field. */
export const toLocalGh = (e164: string): string | null => {
  const normalised = toE164Gh(e164);
  if (!normalised) return null;
  return `0${normalised.slice(4)}`;
};

/** Variants to match legacy `phoneNumber` rows during OTP first-verify. */
export const phoneLookupVariants = (e164: string): string[] => {
  const normalised = toE164Gh(e164);
  if (!normalised) return [];
  const national = normalised.slice(4);
  const local = `0${national}`;
  return Array.from(
    new Set([normalised, `+${GH_COUNTRY_CODE}${national}`, `${GH_COUNTRY_CODE}${national}`, local, national])
  );
};
