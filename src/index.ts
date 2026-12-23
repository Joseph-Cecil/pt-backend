import "dotenv/config";
import { env } from "./config/env"; // validates all env vars at startup

import dns from "dns";
import express, { NextFunction, Request, Response } from 'express';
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
import geoRoutes from "./routes/geoRoutes";
import meRoutes from "./routes/meRoutes";
import whatsappWebhookRoutes from "./routes/whatsappWebhookRoutes";
import adsRoutes from "./routes/adsRoutes";
import scheduledOrderRoutes from "./routes/scheduledOrderRoutes";
import groupOrderRoutes from "./routes/groupOrderRoutes";
import shopPayoutRoutes from "./routes/shopPayoutRoutes";
import binRoutes from "./routes/binRoutes";
import reviewRoutes from "./routes/reviewRoutes";
import promoRoutes from "./routes/promoRoutes";
import User from "./models/user";
import { csrfOriginCheck } from "./middleware/csrfOrigin";

// Node on some Windows networks fails mongodb+srv querySrv against the default resolver.
dns.setServers(["8.8.8.8", "1.1.1.1"]);

cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
});

const app = express();

// Behind Render's load balancer every request arrives from the proxy. Without
// this, express-rate-limit keys the whole world to one address — a single
// attacker exhausts the auth limiter for every user — and req.ip in the audit
// log is the proxy, not the caller. "1" = trust exactly one hop.
app.set("trust proxy", 1);

// Security headers — CORP must be cross-origin so the Vite SPA on :5173
// can read JSON responses from the API on :4000 (separate origins by port).
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

// CORS — only allow the configured frontend origin(s)
const allowedOrigins = [
    env.FRONTEND_URL ?? "http://localhost:5173",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    // Second dev server for a parallel worktree.
    "http://localhost:5174",
].filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        // Allow server-to-server requests (no origin) and listed origins
        // Unlisted origins get no CORS headers, so the browser blocks them
        // without the request surfacing as a 500 in the error logs.
        callback(null, !origin || allowedOrigins.includes(origin));
    },
    credentials: true,
}));

app.use(
    express.json({
        limit: "2mb",
        verify: (req, _res, buf) => {
            // Meta HMAC needs the exact raw bytes — keep them for /api/webhooks/whatsapp.
            const url = (req as { originalUrl?: string; url?: string }).originalUrl || req.url || "";
            if (url.startsWith("/api/webhooks/whatsapp")) {
                (req as any).rawBody = Buffer.from(buf);
            }
        },
    })
);
app.use(cookieParser());

// CSRF: cookie sessions must come from an allow-listed Origin/Referer.
app.use("/api", csrfOriginCheck(allowedOrigins));

// General request limit. Sign-in attempts have their own stricter limits on
// the routes themselves (middleware/authRateLimits).
const isProd = process.env.NODE_ENV === "production";

const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: isProd ? 120 : 1000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later." },
});

app.use("/api", apiLimiter);

app.get("/health", (_req: Request, res: Response) => {
    // readyState 1 = connected. Reporting OK while the database is unreachable
    // stops the platform from ever restarting a broken instance.
    const dbConnected = mongoose.connection.readyState === 1;
    res.status(dbConnected ? 200 : 503).json({
        status: dbConnected ? "ok" : "degraded",
        database: dbConnected ? "connected" : "disconnected",
        uptime: Math.round(process.uptime()),
    });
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
app.use("/api/geo", geoRoutes);
app.use("/api/me", meRoutes);
app.use("/api/webhooks", whatsappWebhookRoutes);
app.use("/api", adsRoutes);
app.use("/api/scheduled-orders", scheduledOrderRoutes);
app.use("/api/group-orders", groupOrderRoutes);
app.use("/api/my/payouts", shopPayoutRoutes);
app.use("/api/bin", binRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/promos", promoRoutes);

// Unknown API paths return JSON. Express's default is an HTML page, which the
// client's response.json() turns into an opaque parse error.
app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ message: "Endpoint not found" });
});

// Terminal error handler. Without one, anything escaping a controller's
// try/catch reaches Express's default handler and returns an HTML stack trace.
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    const status = err?.status || err?.statusCode || 500;

    logger.error(
        { err, path: req.path, method: req.method, status },
        "Unhandled error"
    );

    if (res.headersSent) return;

    res.status(status).json({
        message:
            status < 500
                ? err.message || "Request failed"
                : "Something went wrong. Please try again.",
    });
});

const start = async () => {
    try {
        await mongoose.connect(env.MONGODB_CONNECTION_STRING);
        logger.info("Connected to database");
        try {
            await User.syncIndexes();
        } catch (err) {
            logger.warn({ err }, "Could not sync User indexes");
        }
    } catch (err) {
        // Exit non-zero rather than listening and serving timeouts: the platform
        // can then restart or halt the deploy.
        logger.error({ err }, "Failed to connect to database — exiting");
        process.exit(1);
    }

    mongoose.connection.on("error", (err) =>
        logger.error({ err }, "Database connection error")
    );
    mongoose.connection.on("disconnected", () =>
        logger.warn("Database disconnected")
    );

    const server = app.listen(env.PORT, () => {
        logger.info({ port: env.PORT }, "Server started");
    });

    // Place due scheduled orders. Runs here because the hosting plan has no
    // separate worker; each run is claimed first, so also running
    // `npm run worker` never places an order twice.
    const { materializeDue } = await import("./services/scheduledOrders");
    let placingScheduled = false;
    const placeScheduledOrders = async () => {
        if (placingScheduled) return;
        placingScheduled = true;
        try {
            const result = await materializeDue();
            if (result.created > 0) logger.info(result, "Placed scheduled orders");
        } catch (err) {
            logger.error({ err }, "Placing scheduled orders failed");
        } finally {
            placingScheduled = false;
        }
    };
    const scheduledTimer = setInterval(placeScheduledOrders, env.SCHEDULED_ORDERS_INTERVAL_MS);
    scheduledTimer.unref();
    void placeScheduledOrders();

    // Soft flush of WhatsApp outbound queue every 2 minutes (no-op when not live).
    const { flushWhatsAppOutbound } = await import("./services/whatsappOutbound");
    const flushTimer = setInterval(() => {
        flushWhatsAppOutbound(40).catch((err) =>
            logger.warn({ err }, "WhatsApp outbound flush failed")
        );
    }, 120_000);
    flushTimer.unref();

    // Static-order photos/voice notes are deleted 3 days after creation
    // (Cloudinary asset + Mongo URL refs) to keep the 512MB DB tiny.
    const { cleanupExpiredStaticMedia } = await import("./services/staticMediaCleanup");
    const runMediaCleanup = () =>
        cleanupExpiredStaticMedia().catch((err) =>
            logger.warn({ err }, "static media cleanup failed")
        );
    const mediaCleanupTimer = setInterval(runMediaCleanup, 6 * 60 * 60 * 1000);
    mediaCleanupTimer.unref();
    const mediaCleanupKickoff = setTimeout(runMediaCleanup, 15_000);
    mediaCleanupKickoff.unref();

    const shutdown = async (signal: string) => {
        logger.info({ signal }, "Shutting down");
        server.close(async () => {
            await mongoose.connection.close();
            process.exit(0);
        });
        // Don't let a hung connection block the deploy indefinitely
        setTimeout(() => process.exit(1), 10_000).unref();
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
};

start();