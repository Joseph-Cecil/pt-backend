import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import User from "../models/user";

declare global {
  namespace Express {
    interface Request {
      userId: string;
      role?: string
    }
  }
}

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  let token = req.cookies?.auth_token;

  if (!token && req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
    token = req.headers.authorization.split(" ")[1];
  }

  if (!token) {
    return res.sendStatus(401);
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as jwt.JwtPayload & { id: string, role?: string };
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.sendStatus(401);
    }

    req.userId = user._id.toString();
    (req as any).role = user.get("role");
    next();
  } catch (error) {
    return res.sendStatus(401);
  }
};

export const authorize = (...allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = (req as any).role as string | undefined;
    if (!role) {
      return res.sendStatus(403);
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
      return res.sendStatus(403);
    }
    next();
  };
};

/**
 * Attaches the user when a valid session is present, and does nothing when it
 * isn't. For endpoints that must stay open to anonymous callers but should
 * still link the record to a signed-in customer — a gas order placed while
 * logged in belongs in that customer's order list and notifications.
 */
export const optionalAuthenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  let token = req.cookies?.auth_token;

  if (!token && req.headers.authorization?.startsWith("Bearer ")) {
    token = req.headers.authorization.split(" ")[1];
  }

  if (!token) return next();

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as jwt.JwtPayload & {
      id: string;
    };
    const user = await User.findById(decoded.id);
    if (user) {
      req.userId = user._id.toString();
      (req as any).role = user.get("role");
    }
  } catch {
    // An invalid or expired token is simply treated as anonymous here
  }

  next();
};
