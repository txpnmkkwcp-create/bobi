---
name: LuarGuard Architecture
description: Key architecture decisions for LuarGuard — key systems, routing, API client, auth flow.
---

## Two Separate Key Systems
- **Dashboard keys** (`dashboard_keys` table): Used for web dashboard login and Discord `/login`. 32-char random strings. Admin key comes from `ADMIN_KEY` env (no DB row).
- **License keys** (`license_keys` table): Used for Lua-script whitelist/HWID. Created by Discord `/createkey`. Never used for web login.

**Why:** Intentionally isolated so resellers (buyers) cannot accidentally use panel keys as login keys or vice versa.

## Authentication
- Unified login: `POST /api/dashboard/auth/login` — detects admin (by matching `ADMIN_KEY`) vs buyer (by looking up `dashboard_keys`).
- Sessions stored in `dashboard_sessions` table with bearer tokens in `localStorage` on frontend.
- Failed login attempts tracked in `login_attempts`; 5 failures = 15-minute lockout per key+IP.
- `dashboardAuthMiddleware()` in `src/lib/dashboardAuth.ts` validates bearer tokens on protected routes.

## Dashboard Frontend
- Uses **TanStack Router** (file-based, `routeTree.gen.ts` is auto-generated).
- No generated API hooks — dashboard uses its own `apiFetch` in `src/lib/api.ts` (bearer token in Authorization header, localStorage for token storage).
- Main entry: `src/main.tsx` imports from `./routeTree.gen` and `./styles.css`.
- Routes: `/` (landing), `/dashboard` (buyer login + panel view), `/admin` (admin panel).

## Lua Obfuscation
- `lib/lua-obfuscator` contains a full V2 Enhanced Lua obfuscator.
- Used in the Discord bot and API routes to obfuscate scripts before storing/serving them.

## Loader URLs
- `/files/v4/loaders/:hash.lua` serves obfuscated Lua to Roblox executors.
- `/loader/script/:panelId` serves the bootstrap Lua that fetches the real payload.
- These routes are mounted at the root (not under `/api`) in `app.ts` via `loaderFilesRouter`.

## Free Plan
- A guild's free dashboard key is created when the bot joins an eligible server, and `/freekey` posts the one-time claim button.
- Claiming is atomic and guild-bound: only one member can claim the server's free key; the key then works for Dashboard login and Discord `/login`.
- Free access is 7 days, capped at 75 license keys and 2 panels; the bot leaves when the trial expires.

**Why:** The free offer must be usable from both Discord and the web dashboard while preventing repeated free-key claims in the same server.

**How to apply:** Keep claim state on the guild's `free_trials` row and use an atomic `UPDATE ... WHERE claimed_by_user_id IS NULL` for any future claim UI.

## Discord Bot
- `src/discord/bot.ts` handles: `/createpanel`, `/createkey`, `/login`, `/whitelist`, `/blacklist`, `/hwid-reset`, `/status`, free trial management, and auto-leave logic.
- Bot starts only when `DISCORD_BOT_TOKEN` and `DISCORD_CLIENT_ID` are set.

## How to apply
- When modifying routes, look at the existing patterns in `artifacts/api-server/src/routes/`.
- When modifying the dashboard, the CSS theme is in `src/styles.css`; Tailwind classes use CSS variables defined there.
- `drizzle-zod` generates Zod schemas from Drizzle tables — use `createInsertSchema` and `.omit()`.
