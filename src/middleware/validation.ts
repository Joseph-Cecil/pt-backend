import { Request, Response, NextFunction } from "express";
import { z, ZodSchema } from "zod";
import { body, validationResult } from "express-validator";

// ─── Generic Zod middleware factory ──────────────────────────────────────────

export const validateBody = (schema: ZodSchema) =>
  (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: result.error.flatten().fieldErrors,
      });
    }
    req.body = result.data; // replace with sanitized/coerced data
    next();
  };

// ─── Schemas ─────────────────────────────────────────────────────────────────

export const registerSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/\d/, "Password must contain at least one number"),
  name: z.string().min(1).max(100).optional(),
  phoneNumber: z.string().max(20).optional(),
});

export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token is required"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/\d/, "Password must contain at least one number"),
});

export const otpSendSchema = z.object({
  whatsappNumber: z.string().min(7).max(20),
  channel: z.enum(["whatsapp", "sms"]).optional(),
});

export const otpVerifySchema = z.object({
  whatsappNumber: z.string().min(7).max(20),
  code: z.string().regex(/^\d{6}$/, "Enter the six-digit code"),
  homeAreaId: z.string().min(1).max(64).optional(),
  referralCode: z.string().min(2).max(32).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/\d/, "Password must contain at least one number"),
});

export const mobileMoneyCreateSchema = z.object({
  type: z.enum(["deposit", "withdraw", "cashout", "cashin"], {
    errorMap: () => ({ message: "type must be deposit, withdraw, cashout, or cashin" }),
  }),
  network: z.enum(["MTN", "Telecel", "AT", "Vodafone", "AirtelTigo", "Other"], {
    errorMap: () => ({ message: "network must be MTN, Telecel, or AT" }),
  }),
  amount: z
    .number({ invalid_type_error: "amount must be a number" })
    .positive("Amount must be positive")
    .max(50000, "Amount exceeds maximum of 50,000"),
  customerName: z.string().min(1, "Customer name is required").max(100),
  phoneNumber: z.string().min(7, "Invalid phone number").max(20),
  notes: z.string().max(500).optional(),
  areaName: z.string().max(100).optional(),
  streetName: z.string().max(200).optional(),
  houseNumber: z.string().max(50).optional(),
});

export const mobileMoneyStatusSchema = z.object({
  requestId: z.string().min(1, "Request ID is required"),
  status: z.enum(["pending", "assigned", "in_progress", "completed", "cancelled"], {
    errorMap: () => ({ message: "Invalid status value" }),
  }),
});

export const rateOrderSchema = z.object({
  score: z
    .number({ invalid_type_error: "score must be a number" })
    .int("Score must be a whole number")
    .min(1, "Rating must be at least 1")
    .max(5, "Rating must be at most 5"),
  comment: z.string().max(1000).optional(),
  riderScore: z
    .number({ invalid_type_error: "riderScore must be a number" })
    .int("Rider score must be a whole number")
    .min(1)
    .max(5)
    .optional(),
  riderComment: z.string().max(1000).optional(),
});

// Handler + delivery personnel creation. These endpoints mint real accounts
// with a caller-supplied password, and had no validation at all — an omitted
// password reached bcrypt.hash(undefined) and surfaced as a 500.
export const createStaffSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  email: z.string().email("Invalid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/\d/, "Password must contain at least one number"),
  phoneNumber: z.string().min(7, "Invalid phone number").max(20),
  areaName: z.string().max(100).optional(),
  streetName: z.string().max(200).optional(),
  houseNumber: z.string().max(50).optional(),
});

// ─── Legacy express-validator validators (kept for existing routes) ───────────

const handleValidationErrors = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
};

export const validateMyUserRequest = [
  body("name").optional().isString().notEmpty().withMessage("Name must be a string"),
  body("phoneNumber")
    .optional()
    .isString()
    .notEmpty()
    .withMessage("Phone Number must be a string"),
  body("areaName").optional().isString(),
  body("streetName").optional().isString(),
  body("houseNumber").optional().isString(),
  body("homeAreaId").optional().isString().notEmpty(),
  handleValidationErrors,
];

export const validateMyRestaurantRequest = [
  body("restaurantName").notEmpty().withMessage("Shop Name is required"),
  body("areaName").isString().notEmpty().withMessage("Area Name is Required"),
  body("location").isString().notEmpty().withMessage("Exact Location of your Shop is required"),
  body("estimateDeliveryTime"),
  body("cuisines").isArray().withMessage("Cuisines must be an array").not().isEmpty().withMessage("Cuisines Array cannot be empty"),
  body("menuItems").isArray().withMessage("Menu items must be an array"),
  body("menuItems.*.name").notEmpty().withMessage("Menu item name is required"),
  body("menuItems.*.price").isFloat({ min: 0 }).withMessage("Menu Item Price is required and must be a positive number"),
  handleValidationErrors,
];
