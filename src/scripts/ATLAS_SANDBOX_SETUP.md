# Insert this in MongoDB Atlas (UI)

## 1. Network Access (required or the app cannot connect)

Atlas → **Network Access** → **Add IP Address**

- For local dev: **Add Current IP Address**
- Or temporarily: `0.0.0.0/0` (allow from anywhere) — ok for short redesign work only

Wait ~1 minute after saving.

## 2. Create the redesign database + marker collection

Atlas → **Database** → **Browse Collections** → **Create Database**

| Field | Value |
|--------|--------|
| Database name | `agodeliver_ui_redesign` |
| Collection name | `redesignsandboxmetas` |

## 3. Insert this document into `redesignsandboxmetas`

Click **Insert Document** → switch to JSON view → paste:

```json
{
  "key": "sandbox",
  "label": "AGO Deliver UI redesign sandbox",
  "createdFor": "full-app-redesign-master",
  "notes": "Isolated database for UI/UX redesign. Switch MONGODB_CONNECTION_STRING back to your original DB name to restore prior data."
}
```

Leave `_id` for Atlas to generate.

## 4. Point your local `.env` at the sandbox

In `pt-backend/.env`, change **only** the database name in `MONGODB_CONNECTION_STRING`:

- From: `...mongodb.net/production?...`  (or whatever it is now)
- To:   `...mongodb.net/agodeliver_ui_redesign?...`

Keep user, password, and cluster host the same.

Optional: add this line:

```
REDESIGN_DB_NAME=agodeliver_ui_redesign
```

## 5. Seed the rest (users, shops, banners)

In a terminal on **your machine** (not blocked):

```bash
cd pt-backend
npm run seed:redesign
```

Then start backend:

```bash
npm run dev
```

## 6. Quick check in Atlas

You should see collections under `agodeliver_ui_redesign` such as:

- `redesignsandboxmetas`
- `users`
- `restaurants`
- `adverts`
- `systemsettings`

## Switch back later

Restore the old database name in `.env` (e.g. `production`) and restart the backend. The sandbox DB stays on the cluster unused until you need it again.
