/**
 * Runs the real routes against a throwaway MongoDB.
 *
 *   TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
 *
 * Skipped when TEST_MONGODB_URI is unset. Only a database on this machine is
 * accepted, and it is dropped afterwards. Nothing is sent outside: every key is
 * replaced with a fake one and requests to other hosts are refused.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const uri = process.env.TEST_MONGODB_URI || "";
const isLocal = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(uri);
if (uri && !isLocal) throw new Error("TEST_MONGODB_URI must point at this machine");
const skip = uri ? false : "TEST_MONGODB_URI is not set";
const dbName = `ago_test_${process.pid}`;

const useFakeEnvironment = () => {
  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  Object.assign(process.env, {
    NODE_ENV: "test",
    MONGODB_CONNECTION_STRING: uri,
    JWT_SECRET: "test-only-secret-test-only-secret-test-only",
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test",
    CLOUDINARY_API_SECRET: "test",
    RESEND_API_KEY: "re_test",
    ADMIN_NOTIFY_EMAIL: "admin@example.com",
    TEST_EMAIL: "nobody@example.com",
    FRONTEND_URL: "http://localhost:5173",
    FIREBASE_PROJECT_ID: "test",
    FIREBASE_CLIENT_EMAIL: "test@example.com",
    FIREBASE_PRIVATE_KEY: privateKey,
    VAPID_PUBLIC_KEY: "test",
    VAPID_PRIVATE_KEY: "test",
    VAPID_SUBJECT: "mailto:test@example.com",
    WHATSAPP_TEMPLATES_LIVE: "false",
    WHATSAPP_ACCESS_TOKEN: "",
    WHATSAPP_PHONE_NUMBER_ID: "",
    LOG_LEVEL: "silent",
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    if (url.hostname !== "127.0.0.1") throw new Error(`Blocked in tests: ${url.hostname}`);
    return realFetch(input, init);
  }) as typeof fetch;
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
};

let server: Server;
let base = "";
let m: Record<string, mongoose.Model<any>>;
let scheduled: typeof import("../services/scheduledOrders");

const load = (path: string) => require(path).default;

before(async () => {
  if (skip) return;
  useFakeEnvironment();
  await mongoose.connect(uri, { dbName });

  const express = require("express");
  const app = express();
  app.set("trust proxy", 1);
  app.use(require("cookie-parser")());
  app.use(express.json());
  app.use("/api/admin-order", load("../routes/adminRoutes"));
  app.use("/api/auth", load("../routes/authRoutes"));
  app.use("/api/my/user", load("../routes/myUserRoutes"));
  app.use("/api/my/restaurant", load("../routes/MyRestaurantRoute"));
  app.use("/api/restaurant", load("../routes/RestaurantRoute"));
  app.use("/api/order", load("../routes/OrderRoute"));
  app.use("/api/delivery", load("../routes/deliveryRoutes"));
  app.use("/api/mobile-money", load("../routes/mobileMoneyRoutes"));
  app.use("/api/make-request", load("../routes/StaticOrderRoute"));
  app.use("/api", load("../routes/serviceOrderRoutes"));
  app.use("/api/group-orders", load("../routes/groupOrderRoutes"));

  m = {
    User: load("../models/user"),
    Restaurant: load("../models/restaurant"),
    Order: load("../models/order"),
    StaticOrder: load("../models/staticOrder"),
    GroupOrder: load("../models/groupOrder"),
    ScheduledOrder: load("../models/scheduledOrder"),
    MobileMoneyRequest: load("../models/mobileMoneyRequest"),
    AgentFloat: load("../models/agentFloat"),
    Payout: load("../models/payout"),
    Settings: load("../models/settings"),
    Notification: load("../models/Notification"),
  };
  scheduled = require("../services/scheduledOrders");
  await require("../services/geo").ensureLaunchGeo();
  await Promise.all(Object.values(m).map((model) => model.init()));

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

/* ---------------------------------------------------------------- helpers */

const call = async (method: string, path: string, user?: any, body?: any, headers: any = {}) => {
  const isForm = body instanceof FormData;
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(isForm || body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(user
        ? { Authorization: `Bearer ${jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET!)}` }
        : {}),
      ...headers,
    },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* plain text reply */
  }
  return { status: res.status, body: json };
};

let counter = 0;
const newUser = (role: string, extra: any = {}) => {
  counter += 1;
  return m.User.create({
    role,
    name: `${role} ${counter}`,
    email: `${role}${counter}@example.com`,
    phoneNumber: `024${String(1000000 + counter)}`,
    areaName: "Palas Town",
    ...(role === "customer" ? {} : { passwordHash: "x" }),
    ...extra,
  });
};

const newShop = async (extra: any = {}) => {
  const owner = await newUser("shop_owner");
  const shop = await m.Restaurant.create({
    user: owner._id,
    restaurantName: `Shop ${counter}`,
    phoneNumber: "0200000000",
    areaName: "Palas Town",
    location: "Main road",
    cuisines: ["Local"],
    imageUrl: "https://example.com/a.jpg",
    lastUpdated: new Date(),
    verified: true,
    momoPayout: { network: "MTN", number: "0241112222", accountName: "Secret Name" },
    menuItems: [
      { name: "Rice", price: 30, soldCount30d: 9 },
      { name: "Beans", price: 20 },
    ],
    ...extra,
  });
  return { owner, shop, rice: String(shop.menuItems[0]._id), beans: String(shop.menuItems[1]._id) };
};

const checkout = (user: any, shop: any, cartItems: any[], extra: any = {}) =>
  call(
    "POST",
    "/api/order/checkout/create-checkout-session",
    user,
    {
      restaurantId: String(shop._id),
      cartItems,
      deliveryDetails: { name: "Ama", phoneNumber: "0240000000", areaName: "Palas Town" },
      ...extra,
    },
    { "Idempotency-Key": crypto.randomUUID() }
  );

const riderMove = (rider: any, orderId: string, status: string) =>
  call("PATCH", `/api/delivery/orders/${orderId}/status`, rider, { status });

/** Move a stored job into the past without going through the app. */
const backdate = (model: mongoose.Model<any>, id: unknown, fields: any) =>
  model.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { $set: fields });

const DAY = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------- accounts, privacy */

test("register with name, phone and password, then sign in with the phone", { skip }, async () => {
  const reg = await call("POST", "/api/auth/register", undefined, {
    name: "Ama Serwaa",
    phoneNumber: "0245550001",
    password: "password1",
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.role, "customer");
  assert.equal(reg.body.user.name, "Ama Serwaa");

  const dup = await call("POST", "/api/auth/register", undefined, {
    name: "Other Person",
    phoneNumber: "+233245550001",
    password: "password2",
  });
  assert.equal(dup.status, 409);

  const signIn = await call("POST", "/api/auth/login", undefined, {
    phoneNumber: "0245550001",
    password: "password1",
  });
  assert.equal(signIn.status, 200);
  assert.equal(String(signIn.body.user.id), String(reg.body.user.id));

  const wrong = await call("POST", "/api/auth/login", undefined, {
    phoneNumber: "0245550001",
    password: "wrong-password1",
  });
  assert.equal(wrong.status, 401);
});

test("a profile phone change cannot take a number another account uses", { skip }, async () => {
  const me = await call("POST", "/api/auth/register", undefined, {
    name: "Kwame Mensah",
    phoneNumber: "0245550009",
    password: "password1",
  });
  assert.equal(me.status, 201);
  const account = await m.User.findById(me.body.user.id);

  await newUser("customer", { phoneNumber: "0245550002", whatsappNumber: "+233245550002" });
  const clash = await call("PUT", "/api/my/user", account, { phoneNumber: "0245550002" });
  assert.equal(clash.status, 409);

  const moved = await call("PUT", "/api/my/user", account, { phoneNumber: "0245550010" });
  assert.equal(moved.status, 200);
  const signIn = await call("POST", "/api/auth/login", undefined, {
    phoneNumber: "0245550010",
    password: "password1",
  });
  assert.equal(signIn.status, 200);
  assert.equal(String(signIn.body.user.id), String(account._id));
});

test("a shop owner signs back in with phone and password after opening a shop", { skip }, async () => {
  const reg = await call("POST", "/api/auth/register", undefined, {
    name: "Efua Owusu",
    phoneNumber: "0245550011",
    password: "password1",
  });
  assert.equal(reg.status, 201);
  await m.User.updateOne({ _id: reg.body.user.id }, { role: "shop_owner" });

  const back = await call("POST", "/api/auth/login", undefined, {
    phoneNumber: "0245550011",
    password: "password1",
  });
  assert.equal(back.status, 200);
  assert.equal(back.body.user.role, "shop_owner");

  // An older password account stored with only a local number is found too.
  const bcrypt = require("bcryptjs");
  await newUser("customer", {
    phoneNumber: "0245550012",
    passwordHash: await bcrypt.hash("password1", 10),
  });
  const older = await call("POST", "/api/auth/login", undefined, {
    phoneNumber: "+233245550012",
    password: "password1",
  });
  assert.equal(older.status, 200);
});

test("every delivery fee comes from the admin's settings", { skip }, async () => {
  const admin = await newUser("superadmin");
  const save = (body: any) => call("PATCH", "/api/admin-order/settings", admin, body);
  const saved = await save({
    defaultDeliveryFee: 5,
    gasDeliveryFeeGhs: 12.5,
    wellnessDeliveryFeeGhs: 17,
    staticDeliveryFeeGhs: 6,
    crossAreaFeesGhs: { "palas-town:tesano": 11 },
  });
  assert.equal(saved.status, 200);
  try {
    const { shop, rice } = await newShop();
    const customer = await newUser("customer");
    const cart = [{ menuItemId: rice, quantity: 1 }];
    assert.equal((await checkout(customer, shop, cart)).body.deliveryFee, 5);
    const across = await checkout(customer, shop, cart, {
      deliveryDetails: { name: "Ama", phoneNumber: "0240000000", areaName: "Tesano" },
    });
    assert.equal(across.body.deliveryFee, 11);

    const group = await call("POST", "/api/group-orders", customer, {
      restaurantId: shop._id,
      closesAt: new Date(Date.now() + DAY).toISOString(),
      cartItems: cart,
    });
    assert.equal(group.body.deliveryFee, 5);

    await call("POST", "/api/gas-order", undefined, {
      items: [{ size: "6kg", quantity: 1, exchangeCylinder: true, fillAmountGhs: 100 }],
      deliveryAddress: "Palas Town",
      phoneNumber: "0240000099",
    });
    const gas = await load("../models/gasOrder").findOne({ phoneNumber: "0240000099" });
    assert.equal(gas.deliveryFee, 12.5);

    const rider = await newUser("delivery");
    const newRequest = () =>
      m.StaticOrder.create({
        staticOrder: "Milk",
        name: "Ama",
        phoneNumber: "0240000000",
        deliveryLocation: "Palas Town",
        deliveryPersonnel: rider._id,
      });
    const { quoteStaticOrder } = require("../controllers/StaticOrderController");
    const quoted = await newRequest();
    let status = 200;
    await quoteStaticOrder(
      { params: { orderId: String(quoted._id) }, body: { goodsEstimateGhs: 20 } },
      { status(code: number) { status = code; return this; }, json() { return this; } }
    );
    assert.equal(status, 200);
    assert.equal((await m.StaticOrder.findById(quoted._id)).quote.deliveryFeeGhs, 6);

    const unquoted = await newRequest();
    await call("PATCH", `/api/make-request/admin-static-orders/${unquoted._id}`, admin, { status: "delivered" });
    assert.equal((await m.StaticOrder.findById(unquoted._id)).quote.deliveryFeeGhs, 6);
  } finally {
    await m.Settings.deleteMany({});
  }
});

test("payout details reach the shop's owner and nobody else", { skip }, async () => {
  const { owner, shop, rice } = await newShop();
  const customer = await newUser("customer");
  await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }]);

  const publicShop = await call("GET", `/api/restaurant/${shop._id}`);
  const areaShops = await call("GET", "/api/restaurant/areas/Palas%20Town/shops");
  const history = await call("GET", "/api/order", customer);
  for (const res of [publicShop, areaShops, history]) {
    assert.equal(res.status, 200);
    assert.ok(!JSON.stringify(res.body).includes("0241112222"));
    assert.ok(!JSON.stringify(res.body).includes("momoPayout"));
  }
  const own = await call("GET", "/api/my/restaurant", owner);
  assert.equal(own.body.momoPayout.number, "0241112222");
});

test("shops and riders get the customer's name and phone only", { skip }, async () => {
  const { owner, shop, rice } = await newShop();
  const rider = await newUser("delivery");
  const customer = await newUser("customer", { freeDeliveryCredits: 0 });
  const { body: order } = await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }]);
  await m.Order.updateOne({ _id: order._id }, { deliveryPersonnel: rider._id });

  const queue = await call("GET", "/api/my/restaurant/order", owner);
  const accepted = await call("PATCH", `/api/my/restaurant/order/${order._id}/status`, owner, { status: "received" });
  const jobs = await call("GET", "/api/delivery/orders", rider);
  const seen = await riderMove(rider, order._id, "seen");
  for (const view of [queue.body[0], accepted.body, jobs.body[0], seen.body]) {
    assert.deepEqual(Object.keys(view.user).sort(), ["_id", "name", "phoneNumber"]);
  }
});

/* ------------------------------------------------------------------ checkout */

test("checkout refuses empty carts, sold-out items and shops that aren't open", { skip }, async () => {
  const customer = await newUser("customer");
  const { shop, rice, beans } = await newShop();
  assert.equal((await checkout(customer, shop, [])).status, 400);

  await m.Restaurant.updateOne({ _id: shop._id, "menuItems._id": beans }, { "menuItems.$.soldOut": true });
  assert.equal((await checkout(customer, shop, [{ menuItemId: beans, quantity: 1 }])).status, 400);
  assert.equal((await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }])).status, 201);

  for (const state of [{ isOpen: false }, { disabled: true }, { verified: false }]) {
    const other = await newShop(state);
    const res = await checkout(customer, other.shop, [{ menuItemId: other.rice, quantity: 1 }]);
    assert.equal(res.status, 400, JSON.stringify(state));
  }
});

test("a wrong saved address doesn't use up a free delivery", { skip }, async () => {
  const customer = await newUser("customer", { freeDeliveryCredits: 1 });
  const { shop, rice } = await newShop();
  const res = await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }], {
    savedAddressId: String(new mongoose.Types.ObjectId()),
  });
  assert.equal(res.status, 400);
  assert.equal((await m.User.findById(customer._id)).freeDeliveryCredits, 1);
});

test("saving the shop keeps menu ids, sales counts and payout details", { skip }, async () => {
  const { owner, shop, rice, beans } = await newShop();
  const form = new FormData();
  form.append("restaurantName", "Renamed");
  form.append("phoneNumber", "0200000000");
  form.append("areaName", "Palas Town");
  form.append("location", "Main road");
  form.append("cuisines[0]", "Local");
  form.append("menuItems[0][_id]", rice);
  form.append("menuItems[0][name]", "Jollof");
  form.append("menuItems[0][price]", "35");
  form.append("menuItems[1][name]", "Beans");
  form.append("menuItems[1][price]", "20");
  const res = await call("PUT", "/api/my/restaurant", owner, form);
  assert.equal(res.status, 200);
  const saved = await m.Restaurant.findById(shop._id).select("+momoPayout");
  assert.deepEqual(saved.menuItems.map((i: any) => String(i._id)), [rice, beans]);
  assert.equal(saved.menuItems[0].name, "Jollof");
  assert.equal(saved.menuItems[0].soldCount30d, 9);
  assert.equal(saved.momoPayout.number, "0241112222");
});

/* -------------------------------------------------------------- order steps */

test("after the rider marks 'seen', the shop can accept and the customer can cancel", { skip }, async () => {
  const { owner, shop, rice } = await newShop();
  const rider = await newUser("delivery");
  const customer = await newUser("customer");
  const place = async () => {
    const { body } = await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }]);
    await m.Order.updateOne({ _id: body._id }, { deliveryPersonnel: rider._id });
    assert.equal((await riderMove(rider, body._id, "seen")).status, 200);
    return body._id;
  };

  const accepted = await place();
  const accept = await call("PATCH", `/api/my/restaurant/order/${accepted}/status`, owner, { status: "received" });
  assert.equal(accept.status, 200);
  assert.equal((await call("POST", `/api/order/${accepted}/cancel`, customer, {})).status, 400);

  const rejected = await place();
  const reject = await call("POST", `/api/my/restaurant/order/${rejected}/reject`, owner, { reason: "Sold out" });
  assert.equal(reject.status, 200);

  const cancelled = await place();
  const cancel = await call("POST", `/api/order/${cancelled}/cancel`, customer, {});
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.quote.refundGhs, 38);
});

test("custom prices keep the tip and block payment until all are confirmed", { skip }, async () => {
  const { owner, shop, rice } = await newShop();
  const rider = await newUser("delivery");
  const customer = await newUser("customer");
  const { body: order } = await checkout(
    customer,
    shop,
    [
      { menuItemId: rice, quantity: 1 },
      { menuItemId: "custom-1", name: "Bread", price: 10, quantity: 1 },
      { menuItemId: "custom-2", name: "Milk", price: 5, quantity: 1 },
    ],
    { tipGhs: 5 }
  );
  await m.Order.updateOne({ _id: order._id }, { deliveryPersonnel: rider._id });
  const confirm = (menuItemId: string, price: number) =>
    call("PATCH", `/api/my/restaurant/order/${order._id}/custom-prices`, owner, { prices: [{ menuItemId, price }] });

  assert.equal((await confirm("custom-1", 12)).body.awaitingPriceConfirmation, true);
  assert.equal((await riderMove(rider, order._id, "seen")).status, 200);
  assert.equal((await riderMove(rider, order._id, "outForDelivery")).status, 400);

  const done = await confirm("custom-2", 6);
  assert.equal(done.body.awaitingPriceConfirmation, false);
  assert.equal(done.body.grandTotal, 30 + 12 + 6 + 8 + 5);
  assert.equal((await riderMove(rider, order._id, "outForDelivery")).status, 200);
});

/* ------------------------------------------------------------- group orders */

test("a group order uses menu prices, finds a rider and is placed once", { skip }, async () => {
  const { shop, rice, beans } = await newShop();
  const rider = await newUser("delivery", { isOnline: true });
  const host = await newUser("customer");
  const friend = await newUser("customer");
  const late = new Date(Date.now() + DAY).toISOString();

  const past = await call("POST", "/api/group-orders", host, { restaurantId: shop._id, closesAt: "2020-01-01", cartItems: [] });
  assert.equal(past.status, 400);

  const group = await call("POST", "/api/group-orders", host, {
    restaurantId: shop._id,
    closesAt: late,
    cartItems: [{ menuItemId: rice, quantity: 1, price: 0.01, name: "Cheap" }],
  });
  assert.equal(group.body.members[0].subtotal, 30);
  const joined = await call("POST", `/api/group-orders/${group.body.code}/join`, friend, {
    name: "Kofi",
    cartItems: [{ menuItemId: beans, quantity: 2, price: 0.01, name: "Cheap" }],
  });
  assert.equal(joined.body.members[1].subtotal, 40);
  const huge = await call("POST", `/api/group-orders/${group.body.code}/join`, friend, {
    name: "Kofi",
    cartItems: [{ menuItemId: beans, quantity: 5000 }],
  });
  assert.equal(huge.status, 400);

  // The price rises before the host closes.
  await m.Restaurant.updateOne({ _id: shop._id, "menuItems._id": rice }, { "menuItems.$.price": 32 });
  const results = await Promise.all([
    call("POST", `/api/group-orders/${group.body._id}/close`, host, {}),
    call("POST", `/api/group-orders/${group.body._id}/close`, host, {}),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  const orders = await m.Order.find({ user: host._id });
  assert.equal(orders.length, 1);
  assert.equal(orders[0].totalAmount, 72);
  assert.equal(orders[0].grandTotal, 80);
  assert.equal(orders[0].status, "pending");
  assert.ok(orders[0].deliveryPersonnel);
  await m.User.updateOne({ _id: rider._id }, { isOnline: false });
});

/* --------------------------------------------------------- scheduled orders */

const newSchedule = (user: any, shop: any, menuItemId: string, extra: any = {}) =>
  m.ScheduledOrder.create({
    user: user._id,
    restaurant: shop._id,
    cartItems: [{ menuItemId, name: "Rice", quantity: 1, price: 1 }],
    deliveryDetails: { name: "Ama", phoneNumber: "0240000000", areaName: "Palas Town" },
    cadence: "weekly",
    daysOfWeek: [1],
    timeOfDay: "12:00",
    nextRunAt: new Date(Date.now() - 60_000),
    ...extra,
  });

test("a due scheduled order is placed once, even with two servers running", { skip }, async () => {
  const { shop, rice } = await newShop();
  const customer = await newUser("customer");
  const schedule = await newSchedule(customer, shop, rice);
  await Promise.all([scheduled.materializeDue(), scheduled.materializeDue()]);
  const orders = await m.Order.find({ user: customer._id });
  assert.equal(orders.length, 1);
  assert.equal(orders[0].grandTotal, 38);
  const after = await m.ScheduledOrder.findById(schedule._id);
  assert.equal(after.active, true);
  assert.ok(after.nextRunAt > new Date());
  assert.equal(String(after.lastMaterializedOrder), String(orders[0]._id));
});

test("closed shops and long-missed runs are skipped, not placed", { skip }, async () => {
  const customer = await newUser("customer");
  const closed = await newShop({ isOpen: false });
  const open = await newShop();
  const a = await newSchedule(customer, closed.shop, closed.rice);
  const b = await newSchedule(customer, open.shop, open.rice, { nextRunAt: new Date(Date.now() - 3 * 60 * 60 * 1000) });
  const c = await newSchedule(customer, open.shop, open.rice, { nextRunAt: new Date(Date.now() - 60 * DAY) });
  await scheduled.materializeDue();
  assert.equal(await m.Order.countDocuments({ user: customer._id }), 0);
  for (const s of [a, b, c]) {
    assert.ok((await m.ScheduledOrder.findById(s._id)).nextRunAt > new Date());
  }
  // Told about the first two; nobody needs a message about two months ago.
  assert.equal(await m.Notification.countDocuments({ user: customer._id }), 2);
});

/* ---------------------------------------------------------------- pay weeks */

test("rating an old delivery doesn't move its pay into this week", { skip }, async () => {
  const { computeRiderWeekBreakdown } = require("../services/weeklyPayouts");
  const { computeShopWeek } = require("../services/shopPayouts");
  const { getMondaySundayRange } = require("../utils/jobGuards");
  const { shop, rice } = await newShop();
  const rider = await newUser("delivery");
  const customer = await newUser("customer");
  const { body: order } = await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }]);
  await m.Order.updateOne({ _id: order._id }, { deliveryPersonnel: rider._id });
  for (const status of ["seen", "outForDelivery", "paid", "delivered"]) {
    assert.equal((await riderMove(rider, order._id, status)).status, 200);
  }
  const { start, end } = getMondaySundayRange();
  const thisWeek = () => computeRiderWeekBreakdown(rider._id, start, end);
  assert.equal((await thisWeek()).breakdown.ordersCount, 1);

  const lastWeek = new Date(start.getTime() - 3 * DAY);
  await backdate(m.Order, order._id, { settledAt: lastWeek, deliveredAt: lastWeek, updatedAt: lastWeek });
  const rate = () => call("POST", `/api/order/${order._id}/rate`, customer, { score: 5 });
  assert.equal((await rate()).status, 200);
  assert.equal((await thisWeek()).breakdown.ordersCount, 0);
  assert.equal((await computeShopWeek(shop._id, start, end)).grossSalesGhs, 0);

  // The same holds for a delivery made before settledAt existed.
  await m.Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(String(order._id)) },
    { $unset: { settledAt: "" }, $set: { updatedAt: lastWeek } }
  );
  const before = await computeRiderWeekBreakdown(rider._id, new Date(start.getTime() - 7 * DAY), new Date(start.getTime() - 1));
  assert.equal(before.breakdown.ordersCount, 1);
  assert.equal((await rate()).status, 200);
  assert.equal((await thisWeek()).breakdown.ordersCount, 0);
});

test("a finished job can't be moved to, or claimed by, another rider", { skip }, async () => {
  const { shop, rice } = await newShop();
  const [admin, riderA, riderB, customer] = await Promise.all(
    ["superadmin", "delivery", "delivery", "customer"].map((role) => newUser(role))
  );
  const { body: order } = await checkout(customer, shop, [{ menuItemId: rice, quantity: 1 }]);
  const move = () =>
    call("PATCH", `/api/delivery/orders/${order._id}/reassign`, admin, { deliveryPersonnelId: riderB._id });

  await m.Order.updateOne({ _id: order._id }, { status: "delivered", deliveryPersonnel: null });
  assert.equal((await call("POST", `/api/delivery/orders/${order._id}/assign`, riderB, {})).status, 409);

  await m.Order.updateOne({ _id: order._id }, { deliveryPersonnel: riderA._id });
  assert.equal((await move()).status, 409);
  await m.Order.updateOne({ _id: order._id }, { status: "received" });
  assert.equal((await move()).status, 200);
});

test("admin updates to a request record its settled date and refuse unknown statuses", { skip }, async () => {
  const [admin, riderA, riderB] = await Promise.all(
    ["superadmin", "delivery", "delivery"].map((role) => newUser(role))
  );
  const request = await m.StaticOrder.create({
    staticOrder: "Milk",
    name: "Ama",
    phoneNumber: "0240000000",
    deliveryLocation: "Palas Town",
    deliveryPersonnel: riderA._id,
  });
  const update = (body: any) => call("PATCH", `/api/make-request/admin-static-orders/${request._id}`, admin, body);
  assert.equal((await update({ status: "banana" })).status, 400);
  assert.equal((await update({ status: "delivered" })).status, 200);
  assert.ok((await m.StaticOrder.findById(request._id)).settledAt);
  assert.equal((await update({ deliveryPersonnel: riderB._id })).status, 409);
});

/* ------------------------------------------------------------------- limits */

test("cash-outs can't add up to more than the agent is holding", { skip }, async () => {
  await m.User.updateMany({ role: "delivery" }, { role: "customer" });
  const [admin, agent, customer] = await Promise.all(
    ["superadmin", "delivery", "customer"].map((role) => newUser(role))
  );
  await m.AgentFloat.create({ agent: agent._id, balanceGhs: 500 });
  const cashOut = (amount: number) =>
    call("POST", "/api/mobile-money/create", customer, {
      type: "withdraw",
      network: "MTN",
      amount,
      customerName: "Ama",
      phoneNumber: "0240000000",
    });
  const first = await cashOut(400);
  assert.equal(first.body.status, "assigned");
  const second = await cashOut(300);
  assert.equal(second.body.status, "pending");
  assert.equal(second.body.failureReason, "no float");

  const assign = (requestId: string) =>
    call("POST", "/api/mobile-money/reassign", admin, { requestId, deliveryPersonnelId: agent._id });
  assert.equal((await assign(second.body._id)).status, 409);

  await call("POST", "/api/mobile-money/status", agent, { requestId: first.body._id, status: "in_progress" });
  const done = await call("POST", "/api/mobile-money/status", agent, { requestId: first.body._id, status: "completed" });
  assert.equal(done.status, 200);
  assert.ok((await m.MobileMoneyRequest.findById(first.body._id)).settledAt);
  assert.equal((await m.AgentFloat.findOne({ agent: agent._id })).balanceGhs, 100);
  assert.equal((await assign(first.body._id)).status, 409);
});

test("impossible settings and gas fills are refused", { skip }, async () => {
  const admin = await newUser("superadmin");
  const save = (body: any) => call("PATCH", "/api/admin-order/settings", admin, body);
  assert.equal((await save({ deliveryFeePercentage: 900 })).status, 400);
  assert.equal((await save({ defaultDeliveryFee: 0 })).status, 400);
  const saved = await save({ deliveryFeePercentage: 60 });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.defaultDeliveryFee, 8);

  const gas = (fillAmountGhs: number) =>
    call("POST", "/api/gas-order", undefined, {
      items: [{ size: "6kg", quantity: 1, exchangeCylinder: true, fillAmountGhs }],
      deliveryAddress: "Palas Town",
      phoneNumber: "0240000000",
    });
  assert.equal((await gas(9_999_999)).status, 400);
  assert.equal((await gas(100)).status, 201);
});

/* ------------------------------------------------- sign-in limit (runs last) */

test("page loads don't use up sign-in attempts, but wrong passwords do", { skip }, async () => {
  const user = await newUser("customer");
  const pages = await Promise.all(Array.from({ length: 220 }, () => call("GET", "/api/auth/me", user)));
  assert.ok(pages.every((r) => r.status === 200));

  const wrong = () => call("POST", "/api/auth/login", undefined, { email: "nobody@example.com", password: "wrong-password" });
  assert.notEqual((await wrong()).status, 429);
  let limited = false;
  for (let i = 0; i < 210 && !limited; i += 1) limited = (await wrong()).status === 429;
  assert.ok(limited);
  assert.equal((await call("GET", "/api/auth/me", user)).status, 200);
});
