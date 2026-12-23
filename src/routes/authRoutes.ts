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
} from "../middleware/validation";
import {
  credentialLimiter,
  forgotPasswordLimiter,
  registerLimiter,
} from "../middleware/authRateLimits";

const router = express.Router();

router.post("/register", registerLimiter, validateBody(registerSchema), AuthController.register);
router.post("/login", credentialLimiter, validateBody(loginSchema), AuthController.login);
router.post("/logout", AuthController.logout);

router.post(
  "/forgot-password",
  forgotPasswordLimiter,
  validateBody(forgotPasswordSchema),
  AuthController.forgotPassword
);
router.post("/reset-password", credentialLimiter, validateBody(resetPasswordSchema), AuthController.resetPassword);
router.get("/me", authenticate, AuthController.me);
router.post(
  "/change-password",
  credentialLimiter,
  authenticate,
  validateBody(changePasswordSchema),
  AuthController.changePassword
);

export default router;
