# Secret rotation (human checklist)

Do this **before go-live**, not in git. Phase 0 does not rotate anything automatically.

Treat any secret that has lived in a local `.env`, chat, screenshot, or `AUDIT_REPORT.md` as burned.

| Secret | Where it is used | Action |
|--------|------------------|--------|
| MongoDB user password | `MONGODB_CONNECTION_STRING` | Atlas → Database Access → new password; update host env only |
| `JWT_SECRET` | Auth cookies | Generate 64-byte hex; all sessions invalidate |
| Cloudinary API secret | Image upload | Cloudinary dashboard → regenerate |
| Firebase service-account private key | FCM | New key in Google Cloud; delete the old one |
| Resend API key | Email | Resend dashboard → rotate; use a verified `FROM_EMAIL` domain |
| VAPID keys | Unused web-push env (FCM is runtime) | Rotate or drop in a later phase when env schema is aligned to FCM |
| Frontend `VITE_*` Firebase web config | Public by design | Not a server secret; still do not put Cloudinary/JWT in `VITE_*` |

After rotation:

1. Put values in the host’s env (Render / VPS), never in the repo
2. Confirm `pt-backend/.env` and `pt-frontend/.env` stay gitignored
3. Restart API and SPA
4. Log in on sandbox (`agodeliver_ui_redesign`) and place a test order

Owner: whoever has Atlas / Firebase / Resend access. Tick the Phase 0 “Secrets rotation owned by a human” box in `design-plans/go-live-implementation-plan.md` only after this list is done.
