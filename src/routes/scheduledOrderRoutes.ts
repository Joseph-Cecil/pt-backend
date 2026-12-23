import express from "express";
import { authenticate } from "../middleware/auth";
import ScheduledOrderController from "../controllers/ScheduledOrderController";

const router = express.Router();

router.get("/", authenticate, ScheduledOrderController.listMine);
router.post("/", authenticate, ScheduledOrderController.create);
router.patch("/:id", authenticate, ScheduledOrderController.pause);
router.delete("/:id", authenticate, ScheduledOrderController.remove);

export default router;
