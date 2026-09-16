import express from "express";
import { authenticate } from "../middleware/auth";
import {
  listMyJobs,
  listAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
  getReferralStats,
} from "../controllers/MeController";

const router = express.Router();

router.use(authenticate);
router.get("/jobs", listMyJobs);
router.get("/referral", getReferralStats);
router.get("/addresses", listAddresses);
router.post("/addresses", createAddress);
router.patch("/addresses/:id", updateAddress);
router.delete("/addresses/:id", deleteAddress);

export default router;
