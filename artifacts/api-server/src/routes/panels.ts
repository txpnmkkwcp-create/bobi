import { Router, type IRouter, type Request, type Response } from "express";
import { eq, count } from "drizzle-orm";
import { db, panelsTable, licenseKeysTable, usersTable } from "@workspace/db";
import { obfuscate } from "@workspace/lua-obfuscator";
import { adminMiddleware } from "../lib/auth";

const router: IRouter = Router();


// GET /api/panels — list all panels with summary stats
router.get("/panels", adminMiddleware(), async (_req: Request, res: Response): Promise<void> => {
  const panels = await db.select().from(panelsTable).orderBy(panelsTable.createdAt);

  const withStats = await Promise.all(
    panels.map(async (panel) => {
      const [keysResult] = await db
        .select({ total: count() })
        .from(licenseKeysTable)
        .where(eq(licenseKeysTable.panelId, panel.id));

      const [activeUsersResult] = await db
        .select({ total: count() })
        .from(usersTable)
        .where(eq(usersTable.panelId, panel.id));

      return {
        ...panel,
        totalKeys: keysResult?.total ?? 0,
        totalUsers: activeUsersResult?.total ?? 0,
      };
    }),
  );

  res.json(withStats);
});

// GET /api/panels/:id — single panel detail
router.get("/panels/:id", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const [panel] = await db
    .select()
    .from(panelsTable)
    .where(eq(panelsTable.id, id));

  if (!panel) { res.status(404).json({ error: "Panel not found" }); return; }

  res.json(panel);
});

// PUT /api/panels/:id/script — save raw Lua code for a panel
router.put("/panels/:id/script", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const { luaScript } = req.body as { luaScript?: string };
  if (typeof luaScript !== "string") {
    res.status(400).json({ error: "luaScript must be a string" });
    return;
  }

  const obfuscatedScript = obfuscate(luaScript);

  const [updated] = await db
    .update(panelsTable)
    .set({ luaScript: obfuscatedScript, updatedAt: new Date() })
    .where(eq(panelsTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "Panel not found" }); return; }

  res.json(updated);
});

// GET /api/panels/:id/keys — list keys for a panel
router.get("/panels/:id/keys", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const keys = await db
    .select()
    .from(licenseKeysTable)
    .where(eq(licenseKeysTable.panelId, id))
    .orderBy(licenseKeysTable.createdAt);

  res.json(keys);
});

// GET /api/panels/:id/users — list whitelisted users for a panel
router.get("/panels/:id/users", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid panel id" }); return; }

  const users = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.panelId, id))
    .orderBy(usersTable.createdAt);

  res.json(users);
});

export default router;
