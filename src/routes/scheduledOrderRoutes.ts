import express from "express";
import { authenticate, authorize } from "../middleware/auth";
import ScheduledOrderController from "../controllers/ScheduledOrderController";

const router = express.Router();

router.get("/", authenticate, authorize("customer"), ScheduledOrderController.listMine);
router.post("/", authenticate, authorize("customer"), ScheduledOrderController.create);
router.patch("/:id", authenticate, authorize("customer"), ScheduledOrderController.pause);
router.delete("/:id", authenticate, authorize("customer"), ScheduledOrderController.remove);

export default router;
