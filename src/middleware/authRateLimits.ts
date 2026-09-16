import rateLimit from "express-rate-limit";

const isProd = process.env.NODE_ENV === "production";

/** Tighter than general auth — OTP spray / SMS cost. */
export const otpSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 5 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many OTP requests. Try again later." },
});

/** Forgot-password email spray. */
export const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: isProd ? 5 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many reset requests. Try again later." },
});
