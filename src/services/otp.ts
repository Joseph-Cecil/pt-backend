import OtpChallenge from "../models/otpChallenge";
import { sendOtp, type OtpChannel } from "./otpProvider";
import { generateOtp, hashOtp, otpEquals } from "../utils/otpCrypto";
import {
  OTP_MAX_ATTEMPTS,
  OTP_PER_IP_MAX,
  OTP_PER_IP_WINDOW_MS,
  OTP_PER_NUMBER_MAX,
  OTP_PER_NUMBER_WINDOW_MS,
  OTP_TTL_MS,
} from "../config/otp";

export {
  OTP_TTL_MS,
  OTP_MAX_ATTEMPTS,
  OTP_PER_NUMBER_WINDOW_MS,
  OTP_PER_NUMBER_MAX,
  OTP_PER_IP_WINDOW_MS,
  OTP_PER_IP_MAX,
};

export class OtpRateLimitError extends Error {
  status = 429;
  retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const issueOtp = async (opts: {
  whatsappNumber: string;
  channel: OtpChannel;
  ip: string | null;
}) => {
  const sinceNumber = new Date(Date.now() - OTP_PER_NUMBER_WINDOW_MS);
  const numberCount = await OtpChallenge.countDocuments({
    whatsappNumber: opts.whatsappNumber,
    createdAt: { $gt: sinceNumber },
  });
  if (numberCount >= OTP_PER_NUMBER_MAX) {
    throw new OtpRateLimitError(
      "Too many codes for this number. Wait a few minutes.",
      Math.ceil(OTP_PER_NUMBER_WINDOW_MS / 1000)
    );
  }

  if (opts.ip) {
    const sinceIp = new Date(Date.now() - OTP_PER_IP_WINDOW_MS);
    const ipCount = await OtpChallenge.countDocuments({
      ip: opts.ip,
      createdAt: { $gt: sinceIp },
    });
    if (ipCount >= OTP_PER_IP_MAX) {
      throw new OtpRateLimitError(
        "Too many codes from this network. Try again later.",
        Math.ceil(OTP_PER_IP_WINDOW_MS / 1000)
      );
    }
  }

  const code = generateOtp();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  const challenge = await OtpChallenge.create({
    whatsappNumber: opts.whatsappNumber,
    codeHash: hashOtp(code),
    expiresAt,
    attempts: 0,
    consumedAt: null,
    channel: opts.channel,
    ip: opts.ip,
  });

  try {
    const channel = await sendOtp({
      toE164: opts.whatsappNumber,
      code,
      channel: opts.channel,
    });
    return { channel, expiresAt };
  } catch (err) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    throw err;
  }
};

export const consumeOtp = async (whatsappNumber: string, code: string) => {
  const challenge = await OtpChallenge.findOne({
    whatsappNumber,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .select("+codeHash");

  if (!challenge) {
    return { ok: false as const, reason: "invalid" as const };
  }

  if ((challenge.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    return { ok: false as const, reason: "locked" as const };
  }

  if (!otpEquals(code, challenge.get("codeHash"))) {
    challenge.attempts = (challenge.attempts ?? 0) + 1;
    await challenge.save();
    return { ok: false as const, reason: "mismatch" as const };
  }

  challenge.consumedAt = new Date();
  await challenge.save();
  return { ok: true as const, channel: challenge.channel as OtpChannel };
};
