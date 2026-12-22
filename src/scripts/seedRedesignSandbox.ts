/**
 * Seed the UI-redesign sandbox database.
 *
 * Creates a *separate MongoDB database* (default: agodeliver_ui_redesign)
 * on the same cluster as MONGODB_CONNECTION_STRING. Your original database
 * is never written to.
 *
 *   npm run seed:redesign              # upsert sandbox data
 *   npm run seed:redesign -- --reset   # wipe sandbox DB collections first
 */

import "dotenv/config";
import dns from "dns";
import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/user";
import Restaurant from "../models/restaurant";
import SystemSetting from "../models/systemSetting";
import Advert from "../models/advert";
import AdCampaign from "../models/adCampaign";
import Product from "../models/product";
import { AD_RATE_CARD_GHS } from "../config/adRates";
import { getMondaySundayRange } from "../utils/jobGuards";
import { resolveRedesignUri } from "./redesignDb";
import { ensureLaunchGeo } from "../services/geo";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const RESET = process.argv.includes("--reset");
const PASSWORD = "password123";

const img = (id: string, w = 800) =>
  `https://images.unsplash.com/${id}?w=${w}&q=80&auto=format&fit=crop`;

const RedesignSandboxMeta =
  mongoose.models.RedesignSandboxMeta ||
  mongoose.model(
    "RedesignSandboxMeta",
    new Schema(
      {
        key: { type: String, unique: true },
        label: String,
        createdFor: String,
        notes: String,
      },
      { timestamps: true }
    )
  );

const SEED_USERS = [
  {
    email: "superadmin@agodeliver.local",
    name: "Super Admin",
    role: "superadmin",
    phoneNumber: "0200000001",
    houseNumber: "A1",
    areaName: "Palas Town",
  },
  {
    email: "handler@agodeliver.local",
    name: "Area Handler",
    role: "handler",
    phoneNumber: "0200000005",
    houseNumber: "A5",
    areaName: "Palas Town",
  },
  {
    email: "handler.tesano@agodeliver.local",
    name: "Tesano Handler",
    role: "handler",
    phoneNumber: "0200000015",
    houseNumber: "T1",
    areaName: "Tesano",
  },
  {
    email: "delivery@agodeliver.local",
    name: "Kwame Rider",
    role: "delivery",
    phoneNumber: "0200000002",
    houseNumber: "A2",
    areaName: "Palas Town",
  },
  {
    email: "delivery2@agodeliver.local",
    name: "Ama Rider",
    role: "delivery",
    phoneNumber: "0200000012",
    houseNumber: "A12",
    areaName: "Tesano",
  },
  {
    email: "shopowner@agodeliver.local",
    name: "Auntie Ama",
    role: "shop_owner",
    phoneNumber: "0200000003",
    houseNumber: "A3",
    areaName: "Palas Town",
  },
  {
    email: "shopowner2@agodeliver.local",
    name: "Uncle Kofi",
    role: "shop_owner",
    phoneNumber: "0200000013",
    houseNumber: "B3",
    areaName: "Abeka",
  },
  {
    email: "pharmacy@agodeliver.local",
    name: "Care Pharmacy Owner",
    role: "shop_owner",
    phoneNumber: "0200000014",
    houseNumber: "P1",
    areaName: "Achimota",
  },
  {
    email: "customer@agodeliver.local",
    name: "Test Customer",
    role: "customer",
    phoneNumber: "0200000004",
    houseNumber: "A4",
    areaName: "Palas Town",
  },
  {
    email: "customer.tesano@agodeliver.local",
    name: "Tesano Customer",
    role: "customer",
    phoneNumber: "0200000024",
    houseNumber: "Blue Gate",
    areaName: "Tesano",
  },
].map((u) => ({ ...u, streetName: "Main Street" }));

type SeedShop = {
  restaurantName: string;
  ownerEmail: string;
  areaName: string;
  location: string;
  cuisines: string[];
  category: string;
  estimateDeliveryTime: number;
  imageUrl: string;
  menuItems: Array<{
    name: string;
    price: number;
    imageUrl?: string;
    description?: string;
    category?: string;
    soldOut?: boolean;
  }>;
};

const SEED_RESTAURANTS: SeedShop[] = [
  {
    restaurantName: "Auntie Ama Provisions",
    ownerEmail: "shopowner@agodeliver.local",
    areaName: "Palas Town",
    location: "Palas Town, Main Street",
    cuisines: ["Local", "Groceries"],
    category: "Provisions",
    estimateDeliveryTime: 25,
    imageUrl: img("photo-1542838132-92c53300491e"),
    menuItems: [
      {
        name: "Waakye Pack",
        price: 25,
        category: "Food",
        imageUrl: img("photo-1604329760661-e7b527d8c4a6", 600),
        description: "Rice and beans with stew",
      },
      {
        name: "Gari Soakings",
        price: 12,
        category: "Food",
        imageUrl: img("photo-1546069901-ba9599a7e63c", 600),
        soldOut: true,
      },
      {
        name: "Sachet Water (bag)",
        price: 8,
        category: "Drinks",
        imageUrl: img("photo-1523362625305-9f0ae7f1e0b8", 600),
      },
    ],
  },
  {
    restaurantName: "Kelewele Corner",
    ownerEmail: "shopowner@agodeliver.local",
    areaName: "Palas Town",
    location: "Palas Town, Market Lane",
    cuisines: ["Street Food", "Snacks"],
    category: "Street Food",
    estimateDeliveryTime: 20,
    imageUrl: img("photo-1604329760661-e7b527d8c4a6"),
    menuItems: [
      {
        name: "Kelewele Bowl",
        price: 15,
        category: "Snacks",
        imageUrl: img("photo-1467003909585-2f8a72700288", 600),
      },
      {
        name: "Roasted Plantain",
        price: 10,
        category: "Snacks",
        imageUrl: img("photo-1574484284002-952d92456975", 600),
      },
    ],
  },
  {
    restaurantName: "Palas Chop Bar",
    ownerEmail: "shopowner@agodeliver.local",
    areaName: "Palas Town",
    location: "Palas Town, near the lorry station",
    cuisines: ["Local", "Rice"],
    category: "Chop Bar",
    estimateDeliveryTime: 30,
    imageUrl: img("photo-1414235077428-338989a2e8c0"),
    menuItems: [
      {
        name: "Jollof + Chicken",
        price: 45,
        category: "Food",
        imageUrl: img("photo-1603133872878-684f208fb84b", 600),
      },
      {
        name: "Banku + Okro",
        price: 35,
        category: "Food",
        imageUrl: img("photo-1546069901-d5bfd2cbfb1f", 600),
      },
    ],
  },
  {
    restaurantName: "Tech Hub Gadgets",
    ownerEmail: "shopowner2@agodeliver.local",
    areaName: "Tesano",
    location: "Tesano, Ring Road",
    cuisines: ["Electronics", "Accessories"],
    category: "Electronics",
    estimateDeliveryTime: 40,
    imageUrl: img("photo-1519389950473-47ba0277781c"),
    menuItems: [
      {
        name: "Phone Cable",
        price: 35,
        category: "Accessories",
        imageUrl: img("photo-1583863788434-e58a36330cf0", 600),
      },
      {
        name: "Power Bank",
        price: 120,
        category: "Accessories",
        imageUrl: img("photo-1609091839311-b48b03da2e18", 600),
      },
    ],
  },
  {
    restaurantName: "Tesano Waakye Joint",
    ownerEmail: "shopowner2@agodeliver.local",
    areaName: "Tesano",
    location: "Tesano, behind the church",
    cuisines: ["Local"],
    category: "Chop Bar",
    estimateDeliveryTime: 25,
    imageUrl: img("photo-1504674900247-0877df9cc836"),
    menuItems: [
      {
        name: "Waakye Special",
        price: 30,
        category: "Food",
        imageUrl: img("photo-1604329760661-e7b527d8c4a6", 600),
      },
      {
        name: "Shito Extra",
        price: 5,
        category: "Sides",
        imageUrl: img("photo-1473093295043-cdd812d0e601", 600),
      },
    ],
  },
  {
    restaurantName: "Fresh Mart",
    ownerEmail: "shopowner2@agodeliver.local",
    areaName: "Abeka",
    location: "Abeka, Oak Street",
    cuisines: ["Groceries", "Produce"],
    category: "Groceries",
    estimateDeliveryTime: 30,
    imageUrl: img("photo-1542838132-92c53300491e"),
    menuItems: [
      {
        name: "Tomato Box",
        price: 18,
        category: "Produce",
        imageUrl: img("photo-1592924357228-91a4daadcfea", 600),
      },
      {
        name: "Egg Tray",
        price: 28,
        category: "Dairy",
        imageUrl: img("photo-1582722872445-44dc5f7e3c8f", 600),
      },
      {
        name: "Bread Loaf",
        price: 8,
        category: "Bakery",
        imageUrl: img("photo-1509440159596-0249088772ff", 600),
      },
    ],
  },
  {
    restaurantName: "Abeka Hardware",
    ownerEmail: "shopowner2@agodeliver.local",
    areaName: "Abeka",
    location: "Abeka, Junction",
    cuisines: ["Hardware"],
    category: "Hardware",
    estimateDeliveryTime: 45,
    imageUrl: img("photo-1581094794329-c8112a89af12"),
    menuItems: [
      {
        name: "Torch Light",
        price: 40,
        category: "Tools",
        imageUrl: img("photo-1558618666-fcd25c85cd64", 600),
      },
      {
        name: "Padlock",
        price: 25,
        category: "Tools",
        imageUrl: img("photo-1553062407-98eeb64c6a62", 600),
      },
    ],
  },
  {
    restaurantName: "Achimota Care Pharmacy",
    ownerEmail: "pharmacy@agodeliver.local",
    areaName: "Achimota",
    location: "Achimota, Mall Road",
    cuisines: ["Pharmacy", "Care"],
    category: "Pharmacy",
    estimateDeliveryTime: 35,
    imageUrl: img("photo-1584308666744-24d5c474f2ae"),
    menuItems: [
      {
        name: "Paracetamol 500mg",
        price: 8,
        category: "OTC",
        imageUrl: img("photo-1584308666744-24d5c474f2ae", 600),
      },
      {
        name: "ORS Sachet",
        price: 5,
        category: "OTC",
        imageUrl: img("photo-1471864190281-a93a3070b6de", 600),
      },
    ],
  },
  {
    restaurantName: "Pig Farm Provisions",
    ownerEmail: "shopowner@agodeliver.local",
    areaName: "Pig Farm",
    location: "Pig Farm, main road",
    cuisines: ["Groceries"],
    category: "Provisions",
    estimateDeliveryTime: 30,
    imageUrl: img("photo-1578916175868-58ad63a86d0a"),
    menuItems: [
      {
        name: "Milo Tin",
        price: 45,
        category: "Drinks",
        imageUrl: img("photo-1517487881594-2787fef5ebf7", 600),
      },
      {
        name: "Milk Sachets (x10)",
        price: 20,
        category: "Dairy",
        imageUrl: img("photo-1563636619-e9143da7973b", 600),
      },
    ],
  },
];

const SEED_PRODUCTS = [
  {
    name: "Classic Condoms (3)",
    brand: "Trust",
    price: 12,
    category: "protection",
    description: "Discreet pack",
    imageUrl: img("photo-1584308666744-24d5c474f2ae", 600),
    requiresAgeConfirm: true,
  },
  {
    name: "Emergency Contraception",
    brand: "Postinor",
    price: 35,
    category: "emergency",
    description: "Take within 72 hours",
    imageUrl: img("photo-1471864190281-a93a3070b6de", 600),
    requiresAgeConfirm: true,
  },
  {
    name: "HIV Self-Test Kit",
    brand: "OraQuick",
    price: 55,
    category: "tests",
    description: "Private results",
    imageUrl: img("photo-1579684385127-1ef15d508118", 600),
    requiresAgeConfirm: true,
  },
  {
    name: "Lubricant 50ml",
    brand: "Care",
    price: 28,
    category: "care",
    description: "Water-based",
    imageUrl: img("photo-1556228578-0d85b1a4d571", 600),
    requiresAgeConfirm: false,
  },
  {
    name: "Pregnancy Test",
    brand: "Clearblue",
    price: 22,
    category: "tests",
    imageUrl: img("photo-1582719471384-894fbb16e074", 600),
    requiresAgeConfirm: false,
    soldOut: true,
  },
];

const SEED_ADVERTS = [
  {
    title: "Weekend market run — shops to your gate",
    redirectLink: "http://localhost:5173/search/areaName",
    order: 0,
    isActive: true,
    imageUrl: img("photo-1607082348824-0a96f2a4b9da", 1600),
  },
  {
    title: "Mobile Money at your doorstep",
    redirectLink: "http://localhost:5173/mobile-money/request",
    order: 1,
    isActive: true,
    imageUrl: img("photo-1556742049-0cfed4f6a45d", 1600),
  },
  {
    title: "Install AGO Deliver for faster orders",
    redirectLink: "http://localhost:5173/",
    order: 2,
    isActive: true,
    // The Unsplash photo this used went 404; the frontend ships this rider shot.
    imageUrl: "/home/rider.webp",
  },
];

async function seedRedesignSandbox() {
  if (process.env.NODE_ENV === "production") {
    console.error("Refusing to run seed:redesign when NODE_ENV=production.");
    process.exit(1);
  }

  const baseUri = process.env.MONGODB_CONNECTION_STRING;
  if (!baseUri) {
    console.error("MONGODB_CONNECTION_STRING is not set in .env");
    process.exit(1);
  }

  let uri: string;
  let originalDb: string;
  let redesignDb: string;
  try {
    ({ uri, originalDb, redesignDb } = resolveRedesignUri(baseUri));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }

  if (["production", "prod"].includes(originalDb.toLowerCase())) {
    console.warn(
      `Warning: base URI path is "${originalDb}". Seed will NOT write there — only to sandbox "${redesignDb}".`
    );
  }

  console.log(`Original DB (untouched): ${originalDb}`);
  console.log(`Sandbox DB (target):     ${redesignDb}`);
  console.log(`Mode: ${RESET ? "RESET (sandbox only)" : "additive"}`);

  await mongoose.connect(uri);

  try {
    if (RESET) {
      const collections = await mongoose.connection.db?.collections();
      for (const collection of collections ?? []) {
        await collection.deleteMany({});
      }
      console.log(`Reset: cleared all collections in "${redesignDb}"`);
    }

    await RedesignSandboxMeta.findOneAndUpdate(
      { key: "sandbox" },
      {
        key: "sandbox",
        label: "AGO Deliver UI redesign sandbox",
        createdFor: "full-app-redesign-master",
        notes:
          "Isolated database for UI/UX redesign work. Switch MONGODB_CONNECTION_STRING back to the original DB name to restore prior data.",
      },
      { upsert: true, new: true }
    );

    const { cluster, areas } = await ensureLaunchGeo();
    const areaByName = new Map(areas.map((a) => [a.name, a]));
    console.log(`Geo: cluster ${cluster.slug} with ${areas.length} areas`);

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    let usersCreated = 0;
    for (const user of SEED_USERS) {
      const home = areaByName.get(user.areaName);
      const existing = await User.findOne({ email: user.email });
      if (existing) {
        existing.set("homeAreaId", home?._id);
        existing.areaName = user.areaName;
        existing.name = user.name;
        existing.phoneNumber = user.phoneNumber;
        if (user.role === "delivery" || user.role === "handler") {
          existing.set("clusterId", cluster._id);
        }
        if (user.role === "delivery") {
          existing.set("isOnline", true);
          existing.set("onboardingStatus", "active");
          existing.set("zone", user.areaName);
        }
        await existing.save();
        continue;
      }
      await User.create({
        ...user,
        passwordHash,
        homeAreaId: home?._id,
        clusterId:
          user.role === "delivery" || user.role === "handler" ? cluster._id : undefined,
        isOnline: user.role === "delivery" ? true : undefined,
        onboardingStatus: user.role === "delivery" ? "active" : undefined,
        zone: user.role === "delivery" ? user.areaName : undefined,
        freeDeliveryCredits: user.role === "customer" ? 1 : undefined,
        completedOrdersCount: user.role === "customer" ? 3 : undefined,
      });
      usersCreated++;
    }
    console.log(`Users: ${usersCreated} created / updated`);

    const handler = await User.findOne({ email: "handler@agodeliver.local" });
    for (const email of ["delivery@agodeliver.local", "delivery2@agodeliver.local"]) {
      const rider = await User.findOne({ email });
      if (handler && rider) {
        rider.handlerId = handler._id;
        await rider.save();
      }
    }

    let shopsCreated = 0;
    for (const [index, restaurant] of SEED_RESTAURANTS.entries()) {
      const owner = await User.findOne({ email: restaurant.ownerEmail });
      const area = areaByName.get(restaurant.areaName);
      const existing = await Restaurant.findOne({
        restaurantName: restaurant.restaurantName,
      });
      const payload = {
        restaurantName: restaurant.restaurantName,
        user: owner?._id,
        phoneNumber: `02010001${String(index).padStart(2, "0")}`,
        areaName: restaurant.areaName,
        location: restaurant.location,
        cuisines: restaurant.cuisines,
        category: restaurant.category,
        estimateDeliveryTime: restaurant.estimateDeliveryTime,
        prepTimeMinutes: restaurant.estimateDeliveryTime,
        imageUrl: restaurant.imageUrl,
        menuItems: restaurant.menuItems,
        lastUpdated: new Date(),
        verified: true,
        disabled: false,
        isOpen: true,
        areaId: area?._id,
        deliveryAreaIds: area ? [area._id] : [],
        momoPayout: {
          network: "MTN",
          number: `02410001${String(index).padStart(2, "0")}`,
          accountName: restaurant.restaurantName,
        },
        acceptRate: 0.95,
        rejectionRate: 0.05,
      };
      if (existing) {
        Object.assign(existing, payload);
        existing.markModified("menuItems");
        await existing.save();
        continue;
      }
      await Restaurant.create(payload);
      shopsCreated++;
    }
    console.log(`Shops: ${shopsCreated} created (${SEED_RESTAURANTS.length} total upserted)`);

    let productsCreated = 0;
    for (const product of SEED_PRODUCTS) {
      const existing = await Product.findOne({ name: product.name, brand: product.brand });
      if (existing) {
        Object.assign(existing, product, { isActive: true });
        await existing.save();
        continue;
      }
      await Product.create({ ...product, isActive: true });
      productsCreated++;
    }
    console.log(`Wellness products: ${productsCreated} created / upserted ${SEED_PRODUCTS.length}`);

    await SystemSetting.findOneAndUpdate(
      {},
      { isBannerEnabled: true },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    let advertsCreated = 0;
    for (const advert of SEED_ADVERTS) {
      const existing = await Advert.findOne({ title: advert.title });
      if (existing) {
        Object.assign(existing, advert);
        await existing.save();
        continue;
      }
      await Advert.create(advert);
      advertsCreated++;
    }
    console.log(`House banners: ${advertsCreated} created`);

    const auntie = await Restaurant.findOne({ restaurantName: "Auntie Ama Provisions" });
    const kelewele = await Restaurant.findOne({ restaurantName: "Kelewele Corner" });
    const { start, end } = getMondaySundayRange();

    if (auntie) {
      await AdCampaign.findOneAndUpdate(
        { vendor: auntie._id, placement: "home_plate", startsAt: start },
        {
          vendor: auntie._id,
          placement: "home_plate",
          area: null,
          imageUrl: auntie.imageUrl,
          headline: "Sponsored · Auntie Ama — waakye dey ready",
          startsAt: start,
          endsAt: end,
          priceGhs: AD_RATE_CARD_GHS.home_plate,
          paymentStatus: "paid",
          paymentRef: "SEED-HOME",
          paymentConfirmedAt: new Date(),
          status: "running",
          impressions: 4120,
          clicks: 96,
          attributedOrders: 12,
        },
        { upsert: true, new: true }
      );
      console.log("Sponsor: home_plate running for Auntie Ama Provisions");
    }

    if (kelewele) {
      await AdCampaign.findOneAndUpdate(
        { vendor: kelewele._id, placement: "shop_list", area: "Palas Town", startsAt: start },
        {
          vendor: kelewele._id,
          placement: "shop_list",
          area: "Palas Town",
          imageUrl: kelewele.imageUrl,
          headline: "Sponsored · Kelewele Corner · hot tonight",
          startsAt: start,
          endsAt: end,
          priceGhs: AD_RATE_CARD_GHS.shop_list,
          paymentStatus: "paid",
          paymentRef: "SEED-LIST",
          paymentConfirmedAt: new Date(),
          status: "running",
          impressions: 880,
          clicks: 40,
          attributedOrders: 5,
        },
        { upsert: true, new: true }
      );
      console.log("Sponsor: shop_list running for Kelewele Corner in Palas Town");
    }

    // Pending ad for admin confirm testing
    if (auntie) {
      await AdCampaign.findOneAndUpdate(
        { vendor: auntie._id, placement: "whatsapp_blast", paymentStatus: "pending_confirm" },
        {
          vendor: auntie._id,
          placement: "whatsapp_blast",
          area: "Palas Town",
          imageUrl: auntie.imageUrl,
          headline: "Blast draft — awaiting MoMo confirm",
          startsAt: start,
          endsAt: end,
          priceGhs: AD_RATE_CARD_GHS.whatsapp_blast,
          paymentStatus: "pending_confirm",
          paymentRef: "SEED-PENDING-REF",
          paymentClaimedAt: new Date(),
          status: "draft",
        },
        { upsert: true, new: true }
      );
    }

    const waCustomer = await User.findOne({ whatsappNumber: "+233245128890" });
    if (!waCustomer) {
      await User.create({
        name: "WhatsApp Customer",
        whatsappNumber: "+233245128890",
        phoneNumber: "0245128890",
        phoneVerifiedAt: new Date(),
        authMethod: "whatsapp_otp",
        role: "customer",
        areaName: "Palas Town",
        homeAreaId: areaByName.get("Palas Town")?._id,
        streetName: "Compound Gate",
        houseNumber: "Blue",
        freeDeliveryCredits: 2,
        completedOrdersCount: 4,
      });
      console.log("Users: WhatsApp customer +233245128890");
    }

    const delivery = await User.findOne({ email: "delivery@agodeliver.local" });
    if (delivery) {
      const { getOrCreateFloat, applyFloatMovement } = await import("../services/float");
      const float = await getOrCreateFloat(delivery._id);
      if (Number(float.balanceGhs) < 200) {
        await applyFloatMovement({
          agentId: delivery._id,
          kind: "topup",
          amountGhs: 500,
          note: "seed top-up",
        });
        console.log("Float: Kwame Rider topped to ≥₵500");
      }
    }

    const StaticOrder = (await import("../models/staticOrder")).default;
    const pendingQuote = await StaticOrder.findOne({
      trackingId: { $regex: /^REQ-SEED/ },
    });
    if (!pendingQuote) {
      const customer = await User.findOne({ email: "customer@agodeliver.local" });
      await StaticOrder.create({
        staticOrder: "2 loaves tea bread, 1 tin Milo — seed quote",
        name: customer?.name || "Test Customer",
        phoneNumber: customer?.phoneNumber || "0200000004",
        deliveryLocation: "Palas Town · blue gate",
        additionalInfo: "Seed: awaiting quote accept",
        status: "pending",
        trackingId: `REQ-SEED-${Date.now().toString(36).toUpperCase()}`,
        user: customer?._id || null,
        quote: {
          goodsEstimateGhs: 40,
          shoppingFeeGhs: 10,
          deliveryFeeGhs: 8,
          totalGhs: 58,
          quotedAt: new Date(),
          status: "sent",
        },
      });
      console.log("StaticOrder: awaiting quote seeded");
    }

    const BinCollectorPartner = (await import("../models/binCollectorPartner")).default;
    await BinCollectorPartner.findOneAndUpdate(
      { name: "Seed Bin Partner" },
      {
        name: "Seed Bin Partner",
        whatsappNumber: "+233543737012",
        areas: ["Palas Town", "Tesano", "Abeka"],
        active: true,
        notes: "Replace with municipal / Zoomlion partner before go-live",
      },
      { upsert: true, new: true }
    );

    console.log("\nSandbox ready.");
    console.log(`  Database: ${redesignDb}`);
    console.log(`  Password for email staff/customers: ${PASSWORD}`);
    console.log("  Areas: " + areas.map((a) => a.name).join(", "));
    console.log("  Shops: " + SEED_RESTAURANTS.map((s) => s.restaurantName).join(" · "));
    console.log("  Sponsors: Auntie Ama (home plate) · Kelewele Corner (shop list)");
    console.log("  WhatsApp OTP customer: +233245128890 (dev OTP logged in server)");
    SEED_USERS.forEach((u) => console.log(`  ${u.role.padEnd(12)} ${u.email}`));
  } finally {
    await mongoose.disconnect();
  }
}

seedRedesignSandbox().catch((error) => {
  console.error("Error seeding redesign sandbox:", error);
  process.exit(1);
});
