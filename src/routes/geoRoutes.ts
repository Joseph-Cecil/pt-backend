import express from "express";
import { listClusters, listAreas, quoteFee } from "../controllers/GeoController";

const router = express.Router();

router.get("/clusters", listClusters);
router.get("/areas", listAreas);
router.get("/quote", quoteFee);

export default router;
