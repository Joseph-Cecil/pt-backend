# Session cookie policy (AgoDeliver API)

The web app authenticates with an httpOnly `auth_token` cookie (`pt-backend/src/controllers/AuthController.ts`). Pick SameSite from the **real** deploy topology — not from localhost.

## Local development

- SPA: `http://localhost:5173`, API: `http://localhost:4000`
- Cookie: `Secure=false`, `SameSite=Lax`
- Lax is required so the SPA on another port can still send the cookie on XHR after login

## Production — prefer same site (recommended)

Serve the Vite build and proxy `/api` on one host, e.g. `https://agodeliver.com` → static files + `https://agodeliver.com/api` → Express.

- Cookie: `Secure=true`, `SameSite=Lax` (default when `COOKIE_SAMESITE` is unset)
- Optional override: `COOKIE_SAMESITE=strict|lax|none` in `.env`
- Set `FRONTEND_URL=https://agodeliver.com` (required when `NODE_ENV=production`)
- CORS origin list should include that origin; credentials enabled

This is the topology Phase 0 assumes you will use at go-live. It avoids split-site cookie failure.

## Production — split hosts

Example: `https://app.agodeliver.com` (SPA) and `https://api.agodeliver.com` (API).

Browsers will not send `SameSite=Strict` (or Lax across registrable domains) on cross-site XHR. Either:

1. Put both on a parent domain and use `COOKIE_SAMESITE=lax` plus `Domain=.agodeliver.com`, or
2. Set `COOKIE_SAMESITE=none` (forces `Secure`) and a precise CORS allow-list

Do not leave Strict in place on a split deploy.

## Do not

- Store the JWT in `localStorage` for the web app
- Set `Secure` on http:// localhost (the browser will drop it)
- Point `FRONTEND_URL` at localhost in production
