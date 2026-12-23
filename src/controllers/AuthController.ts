import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/user";
import crypto from "crypto";
import { sendPasswordResetEmail } from "../utils/emailServices";
import { findAreaByIdOrSlugOrName, makeReferralCode } from "../services/geo";
import { phoneLookupVariants, toE164Gh, toLocalGh } from "../utils/phone";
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

export const register = async (req: Request, res: Response) => {
  try {
    const { phoneNumber, password, name, email, homeAreaId, referralCode } = req.body as {
      phoneNumber: string;
      password: string;
      name: string;
      email?: string;
      homeAreaId?: string;
      referralCode?: string;
    };
    if (!name?.trim()) {
      return res.status(400).json({ message: "Enter your name" });
    }

    const e164 = toE164Gh(phoneNumber);
    if (!e164) {
      return res.status(400).json({ message: "Enter a valid Ghana phone number" });
    }

    const variants = phoneLookupVariants(e164);
    const existing = await User.findOne({
      $or: [{ whatsappNumber: e164 }, { phoneNumber: { $in: variants } }],
    }).select("_id");
    if (existing) {
      return res.status(409).json({
        message: "An account with this phone number already exists. Sign in instead.",
      });
    }

    if (email) {
      const emailTaken = await User.findOne({ email: email.toLowerCase().trim() }).select("_id");
      if (emailTaken) {
        return res.status(409).json({ message: "An account with this email already exists." });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const referralCodeOwn = await uniqueReferralCode(name);

    const user = new User({
      phoneNumber: toLocalGh(e164) || phoneNumber.trim(),
      whatsappNumber: e164,
      passwordHash,
      authMethod: "password",
      role: "customer",
      name: name.trim(),
      email: email?.toLowerCase().trim() || undefined,
      referralCode: referralCodeOwn,
    });

    if (homeAreaId) {
      const area = await findAreaByIdOrSlugOrName(homeAreaId);
      if (area) {
        user.set("homeAreaId", area._id);
        user.set("clusterId", area.cluster);
        user.areaName = area.name;
      }
    }

    await user.save();

    if (referralCode) {
      await applyReferralCode(user._id, referralCode);
    }

    const token = generateToken(user._id.toString(), user.get("role"));
    res.cookie("auth_token", token, COOKIE_OPTIONS);
    return res.status(201).json({
      user: {
        id: user._id,
        role: user.role,
        name: user.name,
        phoneNumber: user.phoneNumber,
        homeAreaId: user.get("homeAreaId"),
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Registration failed" });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, phoneNumber, password } = req.body as {
      email?: string;
      phoneNumber?: string;
      password?: string;
    };
    if (!password || (!email && !phoneNumber)) {
      return res.status(400).json({ message: "Phone number (or email) and password are required" });
    }

    let user = null;
    if (phoneNumber) {
      const e164 = toE164Gh(phoneNumber);
      if (!e164) {
        return res.status(401).json({ message: "Invalid phone number or password" });
      }
      const variants = phoneLookupVariants(e164);
      user = await User.findOne({
        $or: [{ whatsappNumber: e164 }, { phoneNumber: { $in: variants } }],
      }).select("+passwordHash role authMethod phoneNumber homeAreaId name email");
    } else if (email) {
      user = await User.findOne({ email: email.toLowerCase().trim() }).select(
        "+passwordHash role authMethod phoneNumber homeAreaId name email"
      );
    }

    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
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
      user: {
        id: user._id,
        email: user.email,
        phoneNumber: user.phoneNumber,
        role: user.role,
        name: user.name,
        homeAreaId: user.get("homeAreaId"),
      },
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
      return res.status(400).json({ message: "This account has no password set. Please contact support." });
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

export default {
  register,
  login,
  me,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
};

