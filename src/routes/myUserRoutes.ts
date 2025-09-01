import express from "express";
import myUserController from "../controllers/myUserController";
import { authenticate } from "../middleware/auth";
import { validateMyUserRequest } from "../middleware/validation";

const router = express.Router();

router.get("/", authenticate, myUserController.getCurrentUser)
router.post("/", authenticate, myUserController.createCurrentUser);
router.put("/", authenticate, validateMyUserRequest, myUserController.updateCurrentUser);



export default router;