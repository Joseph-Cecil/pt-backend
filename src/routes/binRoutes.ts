import { Router } from "express";
import { authenticate, authorize, optionalAuthenticate } from "../middleware/auth";
import {
  assignBinCollector,
  createBinRequest,
  listBinPartners,
  listBinRequests,
  listCollectorBinFees,
  listCollectorBinJobs,
  listMyBinRequests,
  quoteBinFee,
  trackBinByCode,
  updateBinStatus,
  upsertBinPartner,
} from "../controllers/BinController";

const router = Router();

router.get("/quote", quoteBinFee);
router.post("/", optionalAuthenticate, createBinRequest);
router.get("/track/:trackingId", trackBinByCode);
router.get("/mine", authenticate, listMyBinRequests);

router.get(
  "/handler",
  authenticate,
  authorize("handler", "superadmin"),
  listBinRequests
);
router.patch(
  "/handler/:id/assign",
  authenticate,
  authorize("handler", "superadmin"),
  assignBinCollector
);
router.patch(
  "/handler/:id/status",
  authenticate,
  authorize("handler", "superadmin", "delivery"),
  updateBinStatus
);

router.get(
  "/collector",
  authenticate,
  authorize("delivery", "superadmin"),
  listCollectorBinJobs
);
router.get(
  "/collector/fees",
  authenticate,
  authorize("delivery", "superadmin"),
  listCollectorBinFees
);

router.get(
  "/partners",
  authenticate,
  authorize("handler", "superadmin"),
  listBinPartners
);
router.post(
  "/partners",
  authenticate,
  authorize("superadmin"),
  upsertBinPartner
);
router.patch(
  "/partners/:id",
  authenticate,
  authorize("superadmin"),
  upsertBinPartner
);

export default router;
