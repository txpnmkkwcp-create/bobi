import { Router, type IRouter, type Request, type Response } from "express";
import { eq, desc } from "drizzle-orm";
import { db, panelsTable, logsTable } from "@workspace/db";
import { obfuscate } from "@workspace/lua-obfuscator";
import { requireBuyer } from "../lib/dashboardAuth";

const router: IRouter = Router();

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

// GET /api/dashboard/me — buyer dashboard info
router.get("/dashboard/me", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  let panel = null;
  if (ctx.key.panelId) {
    const [panelRow] = await db.select().from(panelsTable).where(eq(panelsTable.id, ctx.key.panelId));
    if (panelRow) {
      panel = {
        id: panelRow.id,
        name: panelRow.name,
        status: panelRow.status,
        lua_script: panelRow.luaScript ?? "",
      };
    }
  }

  // Never expose the raw reusable key string to the browser.
  res.json({
    plan: ctx.key.plan ?? "free",
    key: {
      id: ctx.key.id,
      status: ctx.key.status,
      expires_at: ctx.key.expiresAt,
    },
    panel,
  });
});

// PUT /api/dashboard/me/panel/script — save the buyer's own panel script
router.put("/dashboard/me/panel/script", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  if (!ctx.key.panelId) {
    fail(res, 404, "No panel assigned to your key");
    return;
  }

  const { lua_script } = req.body as { lua_script?: string };
  if (typeof lua_script !== "string") {
    fail(res, 400, "lua_script must be a string");
    return;
  }

  const obfuscatedScript = obfuscate(lua_script);

  const [updated] = await db
    .update(panelsTable)
    .set({ luaScript: obfuscatedScript, updatedAt: new Date() })
    .where(eq(panelsTable.id, ctx.key.panelId))
    .returning({
      id: panelsTable.id,
      name: panelsTable.name,
      status: panelsTable.status,
      luaScript: panelsTable.luaScript,
    });

  if (!updated) {
    fail(res, 404, "Panel not found");
    return;
  }

  res.json({
    panel: {
      id: updated.id,
      name: updated.name,
      status: updated.status,
      lua_script: updated.luaScript ?? "",
    },
  });
});

// GET /api/dashboard/me/panel/logs — logs for the buyer's panel guild
router.get("/dashboard/me/panel/logs", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  if (!ctx.key.panelId) {
    res.json({ logs: [] });
    return;
  }

  const [panel] = await db
    .select({ guildId: panelsTable.guildId })
    .from(panelsTable)
    .where(eq(panelsTable.id, ctx.key.panelId));

  if (!panel?.guildId) {
    res.json({ logs: [] });
    return;
  }

  const logs = await db
    .select({
      id: logsTable.id,
      event: logsTable.eventType,
      description: logsTable.description,
      createdAt: logsTable.createdAt,
    })
    .from(logsTable)
    .where(eq(logsTable.guildId, panel.guildId))
    .orderBy(desc(logsTable.createdAt))
    .limit(100);

  res.json({
    logs: logs.map((l) => ({
      id: l.id,
      event: l.event,
      description: l.description,
      created_at: l.createdAt,
    })),
  });
});

export default router;
