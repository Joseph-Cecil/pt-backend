import express from "express";
import { optionalAuthenticate } from "../middleware/auth";
import {
  createPublicReview,
  getPublicReviews,
} from "../controllers/ReviewController";

const router = express.Router();

router.get("/", getPublicReviews);
router.post("/", optionalAuthenticate, createPublicReview);

export default router;
