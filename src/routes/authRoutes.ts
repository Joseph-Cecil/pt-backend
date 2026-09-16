import express from "express";
import AuthController from "../controllers/AuthController";
import { authenticate } from "../middleware/auth";
import {
  validateBody,
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  otpSendSchema,
  otpVerifySchema,
} from "../middleware/validation";
import { forgotPasswordLimiter, otpSendLimiter } from "../middleware/authRateLimits";

const router = express.Router();

router.post("/register", validateBody(registerSchema), AuthController.register);
router.post("/login", validateBody(loginSchema), AuthController.login);
router.post("/otp/send", otpSendLimiter, validateBody(otpSendSchema), AuthController.otpSend);
router.post("/otp/verify", validateBody(otpVerifySchema), AuthController.otpVerify);
router.post("/logout", AuthController.logout);

router.post(
  "/forgot-password",
  forgotPasswordLimiter,
  validateBody(forgotPasswordSchema),
  AuthController.forgotPassword
);
router.post("/reset-password", validateBody(resetPasswordSchema), AuthController.resetPassword);
router.get("/me", authenticate, AuthController.me);
router.post(
  "/change-password",
  authenticate,
  validateBody(changePasswordSchema),
  AuthController.changePassword
);

export default router;
