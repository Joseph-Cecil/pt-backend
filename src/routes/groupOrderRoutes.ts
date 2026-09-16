import express from "express";
import { authenticate, authorize, optionalAuthenticate } from "../middleware/auth";
import GroupOrderController from "../controllers/GroupOrderController";

const router = express.Router();

router.get("/mine", authenticate, authorize("customer"), GroupOrderController.listMine);
router.post("/", authenticate, authorize("customer"), GroupOrderController.create);
router.get("/:code", optionalAuthenticate, GroupOrderController.getByCode);
router.post("/:code/join", authenticate, authorize("customer"), GroupOrderController.join);
router.post("/:id/close", authenticate, authorize("customer"), GroupOrderController.closeAndOrder);

export default router;
