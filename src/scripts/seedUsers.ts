import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/user";

import { requireNonProductionUri } from "./seedGuards";

// These accounts use a known password and include a superadmin — creating them
// in production would be a straight account-takeover vector.
const { uri: MONGO_URI, dbName } = requireNonProductionUri("seed:users");

const PASSWORD = "Password1";

const SEED_USERS = [
  {
    email: "superadmin@ago.local",
    name: "Super Admin",
    role: "superadmin",
    phoneNumber: "0200000001",
    areaName: "Palas Town",
    streetName: "Main Street",
    houseNumber: "1",
  },
  {
    email: "shopowner@ago.local",
    name: "Shop Owner",
    role: "shop_owner",
    phoneNumber: "0200000002",
    areaName: "Palas Town",
    streetName: "Market Lane",
    houseNumber: "2",
  },
  {
    email: "delivery@ago.local",
    name: "Delivery Person",
    role: "delivery",
    phoneNumber: "0200000003",
    areaName: "Palas Town",
    streetName: "Oak Road",
    houseNumber: "3",
  },
  {
    email: "handler@ago.local",
    name: "Handler",
    role: "handler",
    phoneNumber: "0200000004",
    areaName: "Palas Town",
    streetName: "Oak Road",
    houseNumber: "4",
  },
  {
    email: "customer@ago.local",
    name: "Test Customer",
    role: "customer",
    phoneNumber: "0200000005",
    areaName: "Palas Town",
    streetName: "Palm Avenue",
    houseNumber: "5",
  },
] as const;

async function seedUsers() {
  await mongoose.connect(MONGO_URI!);
  console.log("Connected to MongoDB\n");

  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  for (const u of SEED_USERS) {
    const existing = await User.findOne({ email: u.email });
    if (existing) {
      console.log(`  SKIP  ${u.role.padEnd(12)} ${u.email}  (already exists)`);
      continue;
    }
    await User.create({
      ...u,
      passwordHash,
      authMethod: "password",
    });
    console.log(`  CREATE ${u.role.padEnd(12)} ${u.email}`);
  }

  console.log(`\nAll seed users use password: ${PASSWORD}`);
  console.log("\nLogin credentials:");
  console.log("─────────────────────────────────────────────");
  for (const u of SEED_USERS) {
    console.log(`  ${u.role.padEnd(12)}  ${u.email}  /  ${PASSWORD}`);
  }
  console.log("─────────────────────────────────────────────");

  await mongoose.disconnect();
}

seedUsers().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
