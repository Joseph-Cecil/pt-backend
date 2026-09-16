import { Request, Response, NextFunction } from "express";

/**
 * CSRF mitigation for cookie sessions: mutating requests that carry
 * auth_token must present an Origin (or Referer) on the allow-list.
 * Webhooks and cookie-less clients are skipped.
 */
export const csrfOriginCheck = (allowedOrigins: string[]) => {
  const allowed = new Set(allowedOrigins.filter(Boolean));

  return (req: Request, res: Response, next: NextFunction) => {
    const method = req.method.toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      return next();
    }

    const path = req.originalUrl || req.url || "";
    if (path.startsWith("/api/webhooks/") || path.startsWith("/webhooks/")) {
      return next();
    }

    const hasSessionCookie = Boolean((req as any).cookies?.auth_token);
    if (!hasSessionCookie) {
      return next();
    }

    const origin = req.get("origin") || "";
    const referer = req.get("referer") || "";

    if (origin && allowed.has(origin)) {
      return next();
    }

    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (allowed.has(refOrigin)) {
          return next();
        }
      } catch {
        /* ignore bad referer */
      }
    }

    return res.status(403).json({ message: "Origin not allowed" });
  };
};

/** Pure helper for unit tests. */
export const originAllowed = (
  origin: string | undefined,
  referer: string | undefined,
  allowedOrigins: string[]
): boolean => {
  const allowed = new Set(allowedOrigins.filter(Boolean));
  if (origin && allowed.has(origin)) return true;
  if (referer) {
    try {
      return allowed.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  return false;
};
