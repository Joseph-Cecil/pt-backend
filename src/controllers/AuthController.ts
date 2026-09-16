import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User, { isStaffRole } from "../models/user";
import crypto from "crypto";
import { sendPasswordResetEmail } from "../utils/emailServices";
import { findAreaByIdOrSlugOrName, makeReferralCode } from "../services/geo";
import { phoneLookupVariants, toE164Gh, toLocalGh } from "../utils/phone";
import { consumeOtp, issueOtp, OtpRateLimitError, OTP_TTL_MS } from "../services/otp";
import { applyReferralCode } from "../services/referral";
import { env } from "../config/env";

const uniqueReferralCode = async (name?: string): Promise<string> => {
  for (let i = 0; i < 8; i++) {
    const code = makeReferralCode(name);
    const clash = await User.findOne({ referralCode: code }).select("_id");
    if (!clash) return code;
  }
  return `AGO${Date.now().toString().slice(-6)}`;
};

const generateToken = (id: string, role: string) => {
  return jwt.sign({ id, role }, process.env.JWT_SECRET as string, {
    expiresIn: "7d",
  });
};

const sameSite =
  env.COOKIE_SAMESITE ||
  (env.NODE_ENV === "production" ? "lax" : "lax");

/** Prefer Lax in production (same-site proxy). Set COOKIE_SAMESITE=none for split hosts. */
export const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: env.NODE_ENV === "production" || sameSite === "none",
  sameSite: sameSite as "strict" | "lax" | "none",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

export const register = async (_req: Request, res: Response) => {
  return res.status(410).json({
    message: "Customers sign in with WhatsApp. There is no password account to create.",
  });
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }
    const user = await User.findOne({ email }).select("+passwordHash role authMethod");
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    if (!isStaffRole(user.role)) {
      return res.status(401).json({
        message: "Customers sign in with WhatsApp. Use the number on your account.",
      });
    }
    const hash = user.get("passwordHash");
    if (!hash) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const ok = await bcrypt.compare(password, hash);
    if (!ok) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const token = generateToken(user._id.toString(), user.get("role"));
    res.cookie("auth_token", token, COOKIE_OPTIONS);
    return res.json({
      user: { id: user._id, email: user.email, role: user.role, name: user.name },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Login failed" });
  }
};

export const me = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId).select("-passwordHash");
    if (!user) return res.sendStatus(404);
    return res.json(user);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed" });
  }
};

export const logout = async (req: Request, res: Response) => {
  res.clearCookie("auth_token", COOKIE_OPTIONS);
  return res.json({ message: "Logged out" });
};


const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

/** Store only the digest — the raw token lives solely in the email. */
const hashResetToken = (token: string) =>
  crypto.createHash("sha256").update(token).digest("hex");

/**
 * Start a password reset.
 *
 * Always answers the same way whether or not the address is registered: a
 * differing response here is a free account-enumeration oracle, which matters
 * more on an endpoint anyone can call.
 */
export const forgotPassword = async (req: Request, res: Response) => {
  const genericResponse = {
    message: "If that email is registered, a reset link is on its way.",
  };

  try {
    const { email } = req.body as { email: string };
    const user = await User.findOne({ email });

    if (!user) {
      return res.json(genericResponse);
    }

    const token = crypto.randomBytes(32).toString("hex");
    user.set("resetPasswordTokenHash", hashResetToken(token));
    user.set("resetPasswordExpires", new Date(Date.now() + RESET_TOKEN_TTL_MS));
    await user.save();

    const resetUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/reset-password?token=${token}`;

    // Failure to send must not change the response, or it reintroduces the
    // enumeration signal we just removed.
    if (user.email) {
      sendPasswordResetEmail(user.email, {
        resetUrl,
        name: user.name || undefined,
        expiresInMinutes: RESET_TOKEN_TTL_MS / 60000,
      }).catch((err) => console.error("Failed to send reset email:", err));
    }

    return res.json(genericResponse);
  } catch (err) {
    console.error(err);
    return res.json(genericResponse);
  }
};

/** Complete a reset: single-use token, must be unexpired. */
export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body as { token: string; password: string };

    const user = await User.findOne({
      resetPasswordTokenHash: hashResetToken(token),
      resetPasswordExpires: { $gt: new Date() },
    }).select("+resetPasswordTokenHash +resetPasswordExpires");

    if (!user) {
      return res.status(400).json({
        message: "This reset link is invalid or has expired. Please request a new one.",
      });
    }

    user.set("passwordHash", await bcrypt.hash(password, 10));
    // Consume the token so the link cannot be replayed
    user.set("resetPasswordTokenHash", null);
    user.set("resetPasswordExpires", null);
    await user.save();

    // Do not sign the user in here: whoever holds the link is not necessarily
    // the account owner until they prove it by logging in.
    return res.json({ message: "Password updated. You can now sign in." });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not reset password" });
  }
};

export const changePassword = async (req: Request, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };
    const user = await User.findById((req as any).userId).select("+passwordHash");
    if (!user) return res.sendStatus(404);
    const hash = user.get("passwordHash");
    if (!hash) {
      return res.status(400).json({ message: "This account signs in with WhatsApp, not a password" });
    }
    const ok = await bcrypt.compare(currentPassword, hash);
    if (!ok) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }
    user.set("passwordHash", await bcrypt.hash(newPassword, 10));
    await user.save();
    return res.json({ message: "Password updated" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not change password" });
  }
};

export const otpSend = async (req: Request, res: Response) => {
  try {
    const { whatsappNumber, channel } = req.body as {
      whatsappNumber: string;
      channel?: "whatsapp" | "sms";
    };
    const e164 = toE164Gh(whatsappNumber);
    if (!e164) {
      return res.status(400).json({ message: "Enter a Ghana WhatsApp number" });
    }
    const result = await issueOtp({
      whatsappNumber: e164,
      channel: channel === "sms" ? "sms" : "whatsapp",
      ip: req.ip || null,
    });
    return res.json({
      channel: result.channel,
      expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    });
  } catch (err) {
    if (err instanceof OtpRateLimitError) {
      return res.status(429).json({
        message: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
      });
    }
    const status = (err as { status?: number }).status || 500;
    if (status < 500) {
      return res.status(status).json({
        message: (err as Error).message || "Could not send the code",
      });
    }
    console.error(err);
    return res.status(500).json({ message: "Could not send the code" });
  }
};

export const otpVerify = async (req: Request, res: Response) => {
  try {
    const { whatsappNumber, code, homeAreaId, referralCode } = req.body as {
      whatsappNumber: string;
      code: string;
      homeAreaId?: string;
      referralCode?: string;
    };
    const e164 = toE164Gh(whatsappNumber);
    if (!e164) {
      return res.status(400).json({ message: "Enter a Ghana WhatsApp number" });
    }

    const result = await consumeOtp(e164, code);
    if (!result.ok) {
      if (result.reason === "locked") {
        return res.status(429).json({
          message: "Too many wrong codes. Request a new one.",
        });
      }
      return res.status(401).json({ message: "That code is wrong or has expired" });
    }

    const variants = phoneLookupVariants(e164);
    let user = await User.findOne({
      role: "customer",
      $or: [{ whatsappNumber: e164 }, { phoneNumber: { $in: variants } }],
    });

    if (!user) {
      const referralCodeOwn = await uniqueReferralCode();
      user = await User.create({
        whatsappNumber: e164,
        phoneNumber: toLocalGh(e164),
        phoneVerifiedAt: new Date(),
        authMethod: "whatsapp_otp",
        role: "customer",
        referralCode: referralCodeOwn,
      });
      if (referralCode) {
        await applyReferralCode(user._id, referralCode);
      }
    } else {
      user.set("whatsappNumber", e164);
      user.set("phoneVerifiedAt", new Date());
      user.set("authMethod", "whatsapp_otp");
      if (!user.phoneNumber) user.phoneNumber = toLocalGh(e164) || user.phoneNumber;
    }

    if (homeAreaId) {
      const area = await findAreaByIdOrSlugOrName(homeAreaId);
      if (area) {
        user.set("homeAreaId", area._id);
        user.set("clusterId", area.cluster);
        user.areaName = area.name;
      }
    }

    await user.save();

    const token = generateToken(user._id.toString(), user.get("role"));
    res.cookie("auth_token", token, COOKIE_OPTIONS);
    return res.json({
      user: {
        id: user._id,
        role: user.role,
        name: user.name,
        whatsappNumber: user.get("whatsappNumber"),
        homeAreaId: user.get("homeAreaId"),
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Could not verify the code" });
  }
};

export default {
  register,
  login,
  me,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
  otpSend,
  otpVerify,
};

