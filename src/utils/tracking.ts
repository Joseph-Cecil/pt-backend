import crypto from "crypto";

export const generateTrackingId = (prefix: string) => {
  const randomPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  const timestamp = Date.now().toString(36).toUpperCase();
  return `${prefix}-${timestamp}-${randomPart}`;
};

