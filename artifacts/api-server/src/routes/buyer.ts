import { Router, type IRouter, type Request, type Response } from "express";
import { eq, and, desc, count } from "drizzle-orm";
import { db, panelsTable, usersTable, executionsTable } from "@workspace/db";
import { requireBuyerSession } from "../lib/auth";

const router: IRouter = Router();

// GET /api/me — current buyer profile and all panels
router.get("/me", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyerSession(req, res);
  if (!ctx) return;

  const { session } = ctx;

  const userRecords = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.discordUserId, session.discordUserId))
    .orderBy(desc(usersTable.createdAt));

  const panels = await Promise.all(
    userRecords.map(async (user) => {
      const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, user.panelId));
      if (!panel) return null;
      return { panel, user };
    }),
  );

  res.json({
    discord_user_id: session.discordUserId,
    expires_at: session.expiresAt,
    panels: panels.filter(Boolean),
  });
});

// GET /api/me/panels/:id — single panel detail for the buyer
router.get("/me/panels/:id", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyerSession(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const user = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, ctx.session.discordUserId), eq(usersTable.panelId, id)))
    .then((rows) => rows[0]);

  if (!user) { res.status(403).json({ error: "You do not have access to this panel" }); return; }

  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, id));
  if (!panel) { res.status(404).json({ error: "Panel not found" }); return; }

  res.json({ panel, user });
});

// GET /api/me/panels/:id/executions — executions for this buyer's panel
router.get("/me/panels/:id/executions", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyerSession(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const user = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, ctx.session.discordUserId), eq(usersTable.panelId, id)))
    .then((rows) => rows[0]);

  if (!user) { res.status(403).json({ error: "You do not have access to this panel" }); return; }

  const rows = await db
    .select()
    .from(executionsTable)
    .where(eq(executionsTable.panelId, id))
    .orderBy(desc(executionsTable.createdAt))
    .limit(500);

  const [{ total }] = await db
    .select({ total: count() })
    .from(executionsTable)
    .where(eq(executionsTable.panelId, id));

  res.json({ executions: rows, total });
});

// GET /api/me/panels/:id/script — read raw Lua for the buyer's panel
router.get("/me/panels/:id/script", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyerSession(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const user = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, ctx.session.discordUserId), eq(usersTable.panelId, id)))
    .then((rows) => rows[0]);

  if (!user) { res.status(403).json({ error: "You do not have access to this panel" }); return; }

  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, id));
  if (!panel) { res.status(404).json({ error: "Panel not found" }); return; }

  res.json({ panel_id: panel.id, name: panel.name, lua_script: panel.luaScript ?? "" });
});

// PUT /api/me/panels/:id/script — update raw Lua for the buyer's panel
router.put("/me/panels/:id/script", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyerSession(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const { lua_script } = req.body as { lua_script?: string };
  if (typeof lua_script !== "string") { res.status(400).json({ error: "lua_script must be a string" }); return; }

  const user = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, ctx.session.discordUserId), eq(usersTable.panelId, id)))
    .then((rows) => rows[0]);

  if (!user) { res.status(403).json({ error: "You do not have access to this panel" }); return; }

  const [updated] = await db
    .update(panelsTable)
    .set({ luaScript: lua_script, updatedAt: new Date() })
    .where(eq(panelsTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "Panel not found" }); return; }

  res.json({ panel_id: updated.id, lua_script: updated.luaScript ?? "" });
});

export default router;
