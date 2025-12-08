import express, { Request, Response } from 'express';
import cors from "cors";
import "dotenv/config";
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

mongoose.connect(process.env.MONGODB_CONNECTION_STRING as string).then(() =>
    console.log("connected to a database"));

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
})

const app = express();
app.use(express.json());
app.use(cors());

app.get("/health", async (req: Request, res: Response) => {
    res.send({ message: "Health is OK" })
})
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


app.listen(4000, () => {
    console.log(`Sever started on localhost 4000`)
});