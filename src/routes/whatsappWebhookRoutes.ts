import express from "express";
import { receiveWhatsApp, verifyWhatsApp } from "../controllers/WhatsAppWebhookController";

const router = express.Router();

router.get("/whatsapp", verifyWhatsApp);
router.post("/whatsapp", receiveWhatsApp);

export default router;
