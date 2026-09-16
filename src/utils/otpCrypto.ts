import crypto from "crypto";

export const hashOtp = (code: string) =>
  crypto.createHash("sha256").update(code).digest("hex");

export const generateOtp = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

export const otpEquals = (code: string, codeHash: string) => {
  const a = Buffer.from(hashOtp(code), "hex");
  const b = Buffer.from(codeHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};
