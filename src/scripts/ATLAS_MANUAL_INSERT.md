# Manual Atlas insert guide (UI redesign sandbox)

## Important: open the right database

In Atlas **Data Explorer** sidebar under Cluster0 you have both:

| Database | What it is |
|----------|------------|
| `agodeliver` | Different / empty DB (what your screenshot shows) |
| **`agodeliver_ui_redesign`** | **The redesign sandbox** — users, shops, adverts live here |

1. Click **`agodeliver_ui_redesign`** (not `agodeliver`).
2. Click **Refresh**.
3. You should see collections like: `users`, `restaurants`, `adverts`, `systemsettings`, `redesignsandboxmetas`.

If those already exist, you do **not** need to insert again — the seed already wrote them. Expand each collection and click **Find** to browse documents.

---

## If `agodeliver_ui_redesign` has no collections yet

Do this for each collection below.

### A. Create a collection

1. Select database **`agodeliver_ui_redesign`** (create the DB if missing: **+ Create Database**).
2. Click **+ Create collection**.
3. Collection name = exactly as listed (lowercase plural).
4. Create.

### B. Add a document

1. Open the collection.
2. Click **Insert document** (or **Add data** → **Insert document**).
3. Switch to **{} JSON** view.
4. Delete the default `{}` and paste one JSON block from below.
5. **Insert**.
6. Repeat for each document.

---

## 1. Collection: `redesignsandboxmetas`

```json
{
  "key": "sandbox",
  "label": "AGO Deliver UI redesign sandbox",
  "createdFor": "full-app-redesign-master",
  "notes": "Isolated redesign DB. Switch .env DB name back to restore original data."
}
```

---

## 2. Collection: `systemsettings`

```json
{
  "isBannerEnabled": true
}
```

---

## 3. Collection: `adverts`

Insert **three** documents (one at a time):

```json
{
  "imageUrl": "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=1600&q=80&auto=format&fit=crop",
  "title": "Weekend market run — shops to your gate",
  "redirectLink": "http://localhost:5173/search/areaName",
  "order": 0,
  "isActive": true
}
```

```json
{
  "imageUrl": "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1600&q=80&auto=format&fit=crop",
  "title": "Mobile Money at your doorstep",
  "redirectLink": "http://localhost:5173/mobile-money/request",
  "order": 1,
  "isActive": true
}
```

```json
{
  "imageUrl": "https://images.unsplash.com/photo-1526367790998-02433a30cd31?w=1600&q=80&auto=format&fit=crop",
  "title": "Install AGO Deliver for faster orders",
  "redirectLink": "http://localhost:5173/",
  "order": 2,
  "isActive": true
}
```

---

## 4. Collection: `users`

Password for all is `password123` (hash already baked into `passwordHash`).

Insert these five documents:

```json
{
  "email": "superadmin@agodeliver.local",
  "name": "Super Admin",
  "role": "superadmin",
  "phoneNumber": "0200000001",
  "houseNumber": "A1",
  "areaName": "Central Area",
  "streetName": "Main Street",
  "passwordHash": "$2a$10$0OCDkuSkCFJe3jvtRINjyu4JvUilSUa6VJJc/9kz75KN6McvmqDs6"
}
```

```json
{
  "email": "handler@agodeliver.local",
  "name": "Area Handler",
  "role": "handler",
  "phoneNumber": "0200000005",
  "houseNumber": "A5",
  "areaName": "Central Area",
  "streetName": "Main Street",
  "passwordHash": "$2a$10$0OCDkuSkCFJe3jvtRINjyu4JvUilSUa6VJJc/9kz75KN6McvmqDs6"
}
```

```json
{
  "email": "delivery@agodeliver.local",
  "name": "Delivery Rider",
  "role": "delivery",
  "phoneNumber": "0200000002",
  "houseNumber": "A2",
  "areaName": "Central Area",
  "streetName": "Main Street",
  "passwordHash": "$2a$10$0OCDkuSkCFJe3jvtRINjyu4JvUilSUa6VJJc/9kz75KN6McvmqDs6"
}
```

```json
{
  "email": "shopowner@agodeliver.local",
  "name": "Shop Owner",
  "role": "shop_owner",
  "phoneNumber": "0200000003",
  "houseNumber": "A3",
  "areaName": "Central Area",
  "streetName": "Main Street",
  "passwordHash": "$2a$10$0OCDkuSkCFJe3jvtRINjyu4JvUilSUa6VJJc/9kz75KN6McvmqDs6"
}
```

```json
{
  "email": "customer@agodeliver.local",
  "name": "Test Customer",
  "role": "customer",
  "phoneNumber": "0200000004",
  "houseNumber": "A4",
  "areaName": "Central Area",
  "streetName": "Main Street",
  "passwordHash": "$2a$10$0OCDkuSkCFJe3jvtRINjyu4JvUilSUa6VJJc/9kz75KN6McvmqDs6"
}
```

After inserting the shop owner, open that document, copy its `_id`, then use it as `"user"` in restaurants below.

---

## 5. Collection: `restaurants`

Replace `PASTE_SHOP_OWNER_OBJECT_ID` with the shop owner’s `_id` from Atlas (looks like `6aa0...`).

```json
{
  "user": { "$oid": "PASTE_SHOP_OWNER_OBJECT_ID" },
  "restaurantName": "Auntie Ama Provisions",
  "phoneNumber": "0201000100",
  "areaName": "Central Area",
  "location": "Central Area, Main Street",
  "estimateDeliveryTime": 25,
  "cuisines": ["Local", "Groceries"],
  "menuItems": [
    { "name": "Waakye Pack", "price": 25 },
    { "name": "Gari Soakings", "price": 12 }
  ],
  "imageUrl": "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&q=80&auto=format&fit=crop",
  "lastUpdated": { "$date": "2026-09-08T12:00:00.000Z" },
  "verified": true,
  "disabled": false
}
```

```json
{
  "user": { "$oid": "PASTE_SHOP_OWNER_OBJECT_ID" },
  "restaurantName": "Kelewele Corner",
  "phoneNumber": "0201000101",
  "areaName": "Central Area",
  "location": "Central Area, Market Lane",
  "estimateDeliveryTime": 20,
  "cuisines": ["Street Food", "Snacks"],
  "menuItems": [
    { "name": "Kelewele Bowl", "price": 15 },
    { "name": "Roasted Plantain", "price": 10 }
  ],
  "imageUrl": "https://images.unsplash.com/photo-1604329760661-e7b527d8c4a6?w=800&q=80&auto=format&fit=crop",
  "lastUpdated": { "$date": "2026-09-08T12:00:00.000Z" },
  "verified": true,
  "disabled": false
}
```

If Atlas rejects `$oid` / `$date`, use plain strings instead:

- `"user": "PASTE_SHOP_OWNER_OBJECT_ID"`
- `"lastUpdated": "2026-09-08T12:00:00.000Z"`

---

## There is no `products` collection in this app

Shop catalog items live inside each restaurant as `menuItems`. Admin “products” (if used) is a separate model and was not required for homepage / search redesign.

---

## After inserting

1. Confirm `.env` DB path is `agodeliver_ui_redesign`.
2. Restart backend: `cd pt-backend && npm run dev`
3. Open http://localhost:5173 — banners + shops should load.
4. Login: `customer@agodeliver.local` / `password123`
