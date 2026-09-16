/**
 * Development seed data.
 *
 * Safety rules, in order:
 *   1. The connection string comes from the environment. Never hardcode one —
 *      this file is committed, and a URI written here is a published credential.
 *   2. Refuses to touch a database named `production` / `prod`, or to run at all
 *      when NODE_ENV=production. There is no override; seeding production is
 *      never the intent.
 *   3. Non-destructive by default: existing users and shops are left alone.
 *      Wiping requires an explicit --reset, and even then only off production.
 *
 *   npm run seed              # insert what is missing, touch nothing else
 *   npm run seed -- --reset   # delete all users + shops first (non-prod only)
 */

import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/user";
import Restaurant from "../models/restaurant";
import { requireNonProductionUri } from "./seedGuards";

const RESET = process.argv.includes("--reset");

const PASSWORD = "password123";

const SEED_USERS = [
  { email: "superadmin@palastown.com", name: "Super Admin",   role: "superadmin", phoneNumber: "0200000001", houseNumber: "123" },
  { email: "delivery@palastown.com",   name: "Delivery Person", role: "delivery", phoneNumber: "0200000002", houseNumber: "124" },
  { email: "shopowner@palastown.com",  name: "Shop Owner",    role: "shop_owner", phoneNumber: "0200000003", houseNumber: "125" },
  { email: "customer@palastown.com",   name: "Test Customer", role: "customer",   phoneNumber: "0200000004", houseNumber: "126" },
].map((u) => ({ ...u, areaName: "Central Area", streetName: "Main Street" }));

const SEED_RESTAURANTS = [
  {
    restaurantName: "Pizza Palace", areaName: "Central Area", location: "Central Area, Main Street",
    cuisines: ["Italian", "Pizza"], estimateDeliveryTime: 30,
    menuItems: [{ name: "Margherita Pizza", price: 12.99 }, { name: "Pepperoni Pizza", price: 14.99 }],
    imageUrl: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=500",
  },
  {
    restaurantName: "Burger House", areaName: "Central Area", location: "Central Area, Main Street",
    cuisines: ["American", "Burgers"], estimateDeliveryTime: 25,
    menuItems: [{ name: "Classic Burger", price: 8.99 }, { name: "Cheese Burger", price: 9.99 }],
    imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500",
  },
  {
    restaurantName: "Sushi Express", areaName: "Downtown", location: "Downtown, Market Street",
    cuisines: ["Japanese", "Sushi"], estimateDeliveryTime: 35,
    menuItems: [{ name: "California Roll", price: 6.99 }, { name: "Salmon Nigiri", price: 4.99 }],
    imageUrl: "https://images.unsplash.com/photo-1579584425555-c3ce17fd4351?w=500",
  },
  {
    restaurantName: "Taco Fiesta", areaName: "Downtown", location: "Downtown, Market Street",
    cuisines: ["Mexican", "Tacos"], estimateDeliveryTime: 20,
    menuItems: [{ name: "Beef Taco", price: 3.99 }, { name: "Chicken Taco", price: 3.99 }],
    imageUrl: "https://images.unsplash.com/photo-1565299585323-38d6b0865b47?w=500",
  },
  {
    restaurantName: "Curry Corner", areaName: "West Side", location: "West Side, Oak Street",
    cuisines: ["Indian", "Curry"], estimateDeliveryTime: 40,
    menuItems: [{ name: "Butter Chicken", price: 11.99 }, { name: "Biryani", price: 13.99 }],
    imageUrl: "https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=500",
  },
];

async function seedData() {
  const { uri, dbName } = requireNonProductionUri("seed");

  await mongoose.connect(uri);
  console.log(`Connected to "${dbName}". Mode: ${RESET ? "RESET (destructive)" : "additive"}`);

  try {
    if (RESET) {
      const { deletedCount: users } = await User.deleteMany({});
      const { deletedCount: shops } = await Restaurant.deleteMany({});
      console.log(`Reset: removed ${users} user(s) and ${shops} shop(s)`);
    }

    const passwordHash = await bcrypt.hash(PASSWORD, 10);

    let usersCreated = 0;
    for (const user of SEED_USERS) {
      const existing = await User.findOne({ email: user.email });
      if (existing) continue;
      await User.create({ ...user, passwordHash });
      usersCreated++;
    }
    console.log(`Users: ${usersCreated} created, ${SEED_USERS.length - usersCreated} already present`);

    // Shops need an owner and a phone number — both are required by the schema,
    // so seeding them without one used to fail validation outright.
    const owner = await User.findOne({ email: "shopowner@palastown.com" });

    let shopsCreated = 0;
    for (const [index, restaurant] of SEED_RESTAURANTS.entries()) {
      const existing = await Restaurant.findOne({ restaurantName: restaurant.restaurantName });
      if (existing) continue;
      await Restaurant.create({
        ...restaurant,
        user: owner?._id,
        phoneNumber: `020000010${index}`,
        lastUpdated: new Date(),
        verified: true, // dev data should be visible in search
      });
      shopsCreated++;
    }
    console.log(`Shops: ${shopsCreated} created, ${SEED_RESTAURANTS.length - shopsCreated} already present`);

    console.log("\nSeed accounts (password: " + PASSWORD + ")");
    SEED_USERS.forEach((u) => console.log(`  ${u.role.padEnd(11)} ${u.email}`));
  } finally {
    await mongoose.disconnect();
  }
}

seedData().catch((error) => {
  console.error("Error seeding data:", error);
  process.exit(1);
});
