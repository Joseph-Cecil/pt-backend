import "dotenv/config";
import { env } from "./config/env"; // validates all env vars at startup

import express, { Request, Response } from 'express';
import { logger } from "./utils/logger";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import mongoose from 'mongoose';
import { v2 as cloudinary } from "cloudinary";
import myUserRoute from "./routes/myUserRoutes";
import myRestaurantRoute from "./routes/MyRestaurantRoute";
import restaurantRoute from './routes/RestaurantRoute';
import orderRoute from "./routes/OrderRoute";
import StaticOrderRoute from "./routes/StaticOrderRoute";
import adminRoutes from "./routes/adminRoutes";
import pushRoutes from "./routes/pushRoutes";
import authRoutes from "./routes/authRoutes";
import deliveryRoutes from "./routes/deliveryRoutes";
import mobileMoneyRoutes from "./routes/mobileMoneyRoutes";
import handlerRoutes from "./routes/handlerRoutes";
import serviceOrderRoutes from "./routes/serviceOrderRoutes";
import bannerRoutes from "./routes/bannerRoutes";
import notificationRoutes from "./routes/notificationRoutes";
import settingsRoutes from "./routes/settingsRoutes";

mongoose.connect(env.MONGODB_CONNECTION_STRING).then(() =>
    logger.info("Connected to database"));

cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
});

const app = express();

// Security headers
app.use(helmet());

// CORS — only allow the configured frontend origin
const allowedOrigins = [
    env.FRONTEND_URL ?? "http://localhost:5173",
    "http://localhost:5173",
];
app.use(cors({
    origin: (origin, callback) => {
        // Allow server-to-server requests (no origin) and listed origins
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error("Not allowed by CORS"));
        }
    },
    credentials: true,
}));

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

// Rate limiting — strict on auth, relaxed on general API
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later." },
});

const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later." },
});

app.use("/api/auth", authLimiter);
app.use("/api", apiLimiter);

app.get("/health", (_req: Request, res: Response) => {
    res.json({ message: "Health is OK" });
});

app.use("/api/admin-order", adminRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/push", pushRoutes);
app.use("/api/my/user", myUserRoute);
app.use("/api/my/restaurant", myRestaurantRoute);
app.use("/api/restaurant", restaurantRoute);
app.use("/api/order", orderRoute);
app.use("/api/delivery", deliveryRoutes);
app.use("/api/mobile-money", mobileMoneyRoutes);
app.use("/api/make-request", StaticOrderRoute);
app.use("/api/handler", handlerRoutes);
app.use("/api", serviceOrderRoutes);
app.use("/api", bannerRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/user/settings", settingsRoutes);

app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, "Server started");
});