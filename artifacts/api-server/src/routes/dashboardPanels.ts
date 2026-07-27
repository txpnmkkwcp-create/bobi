import { Router, type IRouter, type Request, type Response } from "express";
import { eq, desc } from "drizzle-orm";
import { db, panelsTable } from "@workspace/db";
import { requireAdmin } from "../lib/dashboardAuth";

const router: IRouter = Router();

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

// GET /api/dashboard/panels — admin only: list all panels
router.get("/dashboard/panels", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

  const panels = await db
    .select({
      id: panelsTable.id,
      name: panelsTable.name,
      status: panelsTable.status,
      description: panelsTable.description,
      guildId: panelsTable.guildId,
      discordChannelId: panelsTable.discordChannelId,
      discordMessageId: panelsTable.discordMessageId,
      buyerRoleId: panelsTable.buyerRoleId,
      createdAt: panelsTable.createdAt,
      updatedAt: panelsTable.updatedAt,
    })
    .from(panelsTable)
    .orderBy(desc(panelsTable.createdAt));

  res.json({ panels });
});

// GET /api/dashboard/panels/:id — admin only: single panel with script
router.get("/dashboard/panels/:id", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

  const id = Number(req.params.id);
  if (isNaN(id)) {
    fail(res, 400, "Invalid panel id");
    return;
  }

  const [panel] = await db
    .select({
      id: panelsTable.id,
      name: panelsTable.name,
      status: panelsTable.status,
      description: panelsTable.description,
      guildId: panelsTable.guildId,
      discordChannelId: panelsTable.discordChannelId,
      discordMessageId: panelsTable.discordMessageId,
      buyerRoleId: panelsTable.buyerRoleId,
      luaScript: panelsTable.luaScript,
      createdAt: panelsTable.createdAt,
      updatedAt: panelsTable.updatedAt,
    })
    .from(panelsTable)
    .where(eq(panelsTable.id, id));

  if (!panel) {
    fail(res, 404, "Panel not found");
    return;
  }

  res.json({ panel });
});

// PUT /api/dashboard/panels/:id/script — admin only: update raw Lua for a panel
router.put("/dashboard/panels/:id/script", async (req: Request, res: Response): Promise<void> => {
  if (!(await requireAdmin(req, res))) return;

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

  const [updated] = await db
    .update(panelsTable)
    .set({ luaScript: lua_script, updatedAt: new Date() })
    .where(eq(panelsTable.id, id))
    .returning({
      id: panelsTable.id,
      name: panelsTable.name,
      status: panelsTable.status,
      luaScript: panelsTable.luaScript,
      updatedAt: panelsTable.updatedAt,
    });

  if (!updated) {
    fail(res, 404, "Panel not found");
    return;
  }

  res.json({ panel: updated });
});

export default router;
