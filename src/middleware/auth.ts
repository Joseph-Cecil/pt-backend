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
    const {authorization} = req.headers;

    if(!authorization || !authorization.startsWith("Bearer ")) {
        return res.sendStatus(401); 
    }

    const token = authorization.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as jwt.JwtPayload & { id: string, role?: string };
        const user = await User.findById(decoded.id);

        if(!user) {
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
