# LuarGuard

A Lua script protection and license management platform for Roblox developers. Script creators can obfuscate their Lua code, manage HWID-locked license keys, and automate distribution through a Discord bot and web dashboard.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm --filter @workspace/dashboard run dev` — run the dashboard (port 23183)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL`, `ADMIN_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + Discord.js 14 bot
- DB: PostgreSQL + Drizzle ORM
- Frontend: React + Vite + TailwindCSS + TanStack Router
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (ESM bundle)

## Where things live

- `artifacts/api-server/src/routes/dashboardAuth.ts` — unified dashboard login (`/api/dashboard/auth/login`)
- `artifacts/api-server/src/routes/dashboardAdmin.ts` — admin key/panel management
- `artifacts/api-server/src/routes/dashboardBuyer.ts` — buyer dashboard data
- `artifacts/api-server/src/lib/dashboardAuth.ts` — auth helpers, rate-limiting, key generation
- `artifacts/api-server/src/discord/bot.ts` — Discord bot with `/login` and `/createkey`
- `artifacts/dashboard/src/routes/` — TanStack Router pages (index, dashboard, admin)
- `artifacts/dashboard/src/lib/api.ts` — central API client with logging
- `lib/db/src/schema/` — all Drizzle table definitions
- `lib/lua-obfuscator/src/index.ts` — Lua obfuscation engine (V2 Enhanced)

## Architecture decisions

- **Two separate key systems:** Dashboard/login keys (`dashboard_keys`) vs panel/script keys (`license_keys`). Intentionally isolated.
- Unified login: `POST /api/dashboard/auth/login` detects admin vs buyer based on the key entered. Admin key comes from `ADMIN_KEY` env var (no DB row).
- Failed login attempts per key/IP are tracked with a 5-failure lockout for 15 minutes.
- Discord `/login` validates against `dashboard_keys`; `/createkey` creates `license_keys` rows.
- Frontend uses `localStorage` for the bearer token. TanStack Router handles routing.
- Security headers via `helmet`; CORS locked to `CORS_ORIGIN` in production.
- Loader URLs at `/files/v4/loaders/:hash.lua` serve obfuscated Lua to Roblox executors.
- Free trial system: guilds can get a 3-day trial via Discord bot join; eligibility gated by server age and member count.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Schema changes in `@workspace/db` require rebuilding dist declarations (`pnpm run typecheck:libs`).
- Only the `Guilds` Discord intent is enabled — privileged intents must be enabled in the Discord Developer Portal first.
- `ADMIN_KEY` must be set before the API server starts; there is no default fallback.
- In production, `CORS_ORIGIN` must be set to the exact dashboard origin or cross-origin requests will fail.
- Logo lives in `artifacts/dashboard/public/luarguard-logo.png` and is referenced via `src/assets/luarguard-logo.png.asset.json` (which points to `/luarguard-logo.png`).

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
