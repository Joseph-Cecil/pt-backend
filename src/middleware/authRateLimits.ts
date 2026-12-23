import rateLimit from "express-rate-limit";

const isProd = process.env.NODE_ENV === "production";

/**
 * Password guessing. Only failed attempts count, so customers who share one
 * mobile network address don't lock each other out, and session checks
 * (/auth/me) never use up the allowance.
 */
export const credentialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 20 : 200,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many failed attempts. Please try again in 15 minutes." },
});

/** Counts every attempt, because successful sign-ups are what gets abused. */
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 20 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many sign-ups from this network. Please try again in 15 minutes." },
});

/** Forgot-password email spray. */
export const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: isProd ? 5 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many reset requests. Try again later." },
});
