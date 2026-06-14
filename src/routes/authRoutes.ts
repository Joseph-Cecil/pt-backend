import express from "express";
import AuthController from "../controllers/AuthController";
import { authenticate } from "../middleware/auth";
import { validateBody, registerSchema, loginSchema } from "../middleware/validation";

const router = express.Router();

router.post("/register", validateBody(registerSchema), AuthController.register);
router.post("/login", validateBody(loginSchema), AuthController.login);
router.post("/logout", AuthController.logout);
router.get("/me", authenticate, AuthController.me);

export default router;

