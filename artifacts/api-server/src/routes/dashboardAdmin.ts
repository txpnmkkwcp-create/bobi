import { Router, type IRouter, type Request, type Response } from "express";
import { eq, desc, inArray } from "drizzle-orm";
import { db, dashboardKeysTable, panelsTable, guildSettingsTable } from "@workspace/db";
import { obfuscate } from "@workspace/lua-obfuscator";
import { requireAdmin, requireAdminSession, generateDashboardKey } from "../lib/dashboardAuth";
import { isValidPlan, getPlanConfig } from "../lib/plans";
import { addThirtyDays } from "../lib/time";
import { logger } from "../lib/logger";
import { generatePanelLoaderHash } from "../lib/keys";
import { getBotGuilds, leaveBotGuild } from "../discord/bot";

const router: IRouter = Router();

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

// GET /api/dashboard/admin/panels — list panels linked to the admin's logged-in servers
router.get("/dashboard/admin/panels", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireAdminSession(req, res);
  if (!ctx) return;

  let allowedGuildIds: string[] | null = null;
  if (ctx.session.keyId != null) {
    const rows = await db
      .select({ guildId: guildSettingsTable.guildId })
      .from(guildSettingsTable)
      .where(eq(guildSettingsTable.dashboardKeyId, ctx.session.keyId));
    allowedGuildIds = rows.map((r) => r.guildId);
  }

  if (allowedGuildIds != null && allowedGuildIds.length === 0) {
    res.json({ panels: [] });
    return;
  }

  const panelsQuery =
    allowedGuildIds != null
      ? db
          .select({
            id: panelsTable.id,
            name: panelsTable.name,
            status: panelsTable.status,
            guild_id: panelsTable.guildId,
            lua_script: panelsTable.luaScript,
          })
          .from(panelsTable)
          .where(inArray(panelsTable.guildId, allowedGuildIds))
      : db
          .select({
            id: panelsTable.id,
            name: panelsTable.name,
            status: panelsTable.status,
            guild_id: panelsTable.guildId,
            lua_script: panelsTable.luaScript,
          })
          .from(panelsTable);

  const panels = await panelsQuery.orderBy(panelsTable.name);
  res.json({ panels });
});

// PUT /api/dashboard/admin/panels/:id/script — update raw Lua for a panel
router.put("/dashboard/admin/panels/:id/script", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireAdminSession(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) {
    fail(res, 400, "Invalid panel id");
    return;
  }

  const { lua_script } = req.body as { lua_script?: string };
  if (typeof lua_script !== "string") {
    fail(res, 400, "lua_script must be a string");
    return;
  }

  const obfuscatedScript = obfuscate(lua_script);

  const [panel] = await db
    .select({ id: panelsTable.id, guildId: panelsTable.guildId })
    .from(panelsTable)
    .where(eq(panelsTable.id, id));

  if (!panel) {
    fail(res, 404, "Panel not found");
    return;
  }

  if (ctx.session.keyId != null && panel.guildId) {
    const rows = await db
      .select({ guildId: guildSettingsTable.guildId })
      .from(guildSettingsTable)
      .where(eq(guildSettingsTable.dashboardKeyId, ctx.session.keyId));
    const allowed = new Set(rows.map((r) => r.guildId));
    if (!allowed.has(panel.guildId)) {
      fail(res, 403, "Panel is not in a server linked to your key");
      return;
    }
  }

  const [updated] = await db
    .update(panelsTable)
    .set({ luaScript: obfuscatedScript, updatedAt: new Date() })
    .where(eq(panelsTable.id, id))
    .returning({
      id: panelsTable.id,
      name: panelsTable.name,
      status: panelsTable.status,
      guild_id: panelsTable.guildId,
      lua_script: panelsTable.luaScript,
    });

  res.json({ panel: updated });
});

// POST /api/dashboard/admin/panels — create a new panel under the new dashboard admin auth
router.post("/dashboard/admin/panels", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

  const { name, lua_script } = req.body as { name?: string; lua_script?: string };
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    fail(res, 400, "name is required");
    return;
  }
  if (lua_script !== undefined && typeof lua_script !== "string") {
    fail(res, 400, "lua_script must be a string");
    return;
  }

  try {
    const obfuscatedScript = lua_script ? obfuscate(lua_script) : null;
    const [panel] = await db
      .insert(panelsTable)
      .values({ name: name.trim(), luaScript: obfuscatedScript, status: "active", loaderHash: generatePanelLoaderHash() })
      .returning();
    res.json({ panel });
  } catch (err) {
    logger.error({ err }, "Failed to create panel");
    fail(res, 500, "Failed to create panel");
  }
});

// GET /api/dashboard/admin/keys — list all dashboard login keys
router.get("/dashboard/admin/keys", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

  const keys = await db
    .select()
    .from(dashboardKeysTable)
    .orderBy(desc(dashboardKeysTable.createdAt));

  res.json({ keys });
});

// POST /api/dashboard/admin/keys — generate a new buyer login key
router.post("/dashboard/admin/keys", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

  const { panel_id, plan } = req.body as { panel_id?: number; plan?: string };
  let panelId: number | null = null;

  if (panel_id !== undefined && panel_id !== null) {
    if (typeof panel_id !== "number" || isNaN(panel_id)) {
      fail(res, 400, "panel_id must be a number");
      return;
    }
    const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, panel_id));
    if (!panel) {
      fail(res, 404, "Panel not found");
      return;
    }
    panelId = panel_id;
  }

  const selectedPlan = plan && isValidPlan(plan) ? plan : "free";
  const expiresAt = addThirtyDays();
  const [key] = await db
    .insert(dashboardKeysTable)
    .values({
      key: generateDashboardKey(),
      role: "buyer",
      plan: selectedPlan,
      status: "active",
      panelId,
      expiresAt,
      createdBy: "admin",
    })
    .returning();

  res.json({ key, plan: getPlanConfig(selectedPlan) });
});

// DELETE /api/dashboard/admin/keys/:id — revoke a buyer login key
router.delete("/dashboard/admin/keys/:id", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

  const id = Number(req.params.id);
  if (isNaN(id)) {
    fail(res, 400, "Invalid key id");
    return;
  }

  const [updated] = await db
    .update(dashboardKeysTable)
    .set({ status: "revoked", revokedAt: new Date() })
    .where(eq(dashboardKeysTable.id, id))
    .returning();

  if (!updated) {
    fail(res, 404, "Key not found");
    return;
  }

  res.json({ ok: true });
});

// GET /api/dashboard/admin/guilds — list Discord servers the bot is currently in
router.get("/dashboard/admin/guilds", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;
  const guilds = await getBotGuilds();
  res.json({ guilds });
});

// POST /api/dashboard/admin/guilds/:id/leave — make the bot leave a server
router.post("/dashboard/admin/guilds/:id/leave", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;
  const guildId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const ok = await leaveBotGuild(guildId);
  res.json({ ok });
});

export default router;
