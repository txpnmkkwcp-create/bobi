import { Router, type IRouter, type Request, type Response } from "express";
import { eq, and, count } from "drizzle-orm";
import { db, ffaScriptsTable } from "@workspace/db";
import { obfuscate } from "@workspace/lua-obfuscator";
import { requireBuyer } from "../lib/dashboardAuth";
import { getPlanConfig } from "../lib/plans";
import { generatePanelLoaderHash } from "../lib/keys";
import { inferLoaderDomain } from "./loader";

const router: IRouter = Router();

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

function canUseFfa(plan: string): boolean {
  return getPlanConfig(plan as any).maxFfaScripts !== 0;
}

async function hasReachedFfaLimit(plan: string, dashboardKeyId: number): Promise<boolean> {
  const config = getPlanConfig(plan as any);
  if (config.maxFfaScripts < 0) return false;
  const [{ total }] = await db
    .select({ total: count() })
    .from(ffaScriptsTable)
    .where(eq(ffaScriptsTable.dashboardKeyId, dashboardKeyId));
  return total >= config.maxFfaScripts;
}

// GET /api/dashboard/me/ffa-scripts — list buyer's FFA scripts for their panel
router.get("/dashboard/me/ffa-scripts", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  const scripts = await db
    .select()
    .from(ffaScriptsTable)
    .where(eq(ffaScriptsTable.dashboardKeyId, ctx.key.id))
    .orderBy(ffaScriptsTable.createdAt);

  const domain = inferLoaderDomain();
  res.json({
    scripts: scripts.map((s) => {
      const loaderUrl = `${domain}/files/ffa/${s.hash}.lua`;
      return {
        id: s.id,
        hash: s.hash,
        status: s.status,
        loader_url: loaderUrl,
        loader_script: `loadstring(game:HttpGet("${loaderUrl}"))()`,
        created_at: s.createdAt,
        updated_at: s.updatedAt,
      };
    }),
  });
});

// POST /api/dashboard/me/ffa-scripts — create a new FFA script
router.post("/dashboard/me/ffa-scripts", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  const plan = ctx.key.plan ?? "free";
  if (!canUseFfa(plan)) {
    fail(res, 403, "FFA scripts are not available on the free plan");
    return;
  }

  if (await hasReachedFfaLimit(plan, ctx.key.id)) {
    fail(res, 403, "You have reached the FFA script limit for your plan");
    return;
  }

  const { lua_script } = req.body as { lua_script?: string };
  if (typeof lua_script !== "string" || lua_script.trim().length === 0) {
    fail(res, 400, "lua_script is required");
    return;
  }

  const hash = generatePanelLoaderHash();
  const obfuscatedScript = obfuscate(lua_script);

  const [script] = await db
    .insert(ffaScriptsTable)
    .values({
      dashboardKeyId: ctx.key.id,
      hash,
      luaScript: obfuscatedScript,
      status: "active",
    })
    .returning();

  const domain = inferLoaderDomain();
  const loaderUrl = `${domain}/files/ffa/${script.hash}.lua`;
  res.json({
    script: {
      id: script.id,
      hash: script.hash,
      status: script.status,
      loader_url: loaderUrl,
      loader_script: `loadstring(game:HttpGet("${loaderUrl}"))()`,
      created_at: script.createdAt,
      updated_at: script.updatedAt,
    },
  });
});

// PATCH /api/dashboard/me/ffa-scripts/:id/kill — disable the script
router.patch("/dashboard/me/ffa-scripts/:id/kill", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) {
    fail(res, 400, "Invalid script id");
    return;
  }

  const [script] = await db
    .update(ffaScriptsTable)
    .set({ status: "killed", updatedAt: new Date() })
    .where(
      and(
        eq(ffaScriptsTable.id, id),
        eq(ffaScriptsTable.dashboardKeyId, ctx.key.id),
      ),
    )
    .returning();

  if (!script) {
    fail(res, 404, "Script not found");
    return;
  }

  res.json({ ok: true, status: script.status });
});

// PATCH /api/dashboard/me/ffa-scripts/:id/activate — re-enable the script
router.patch("/dashboard/me/ffa-scripts/:id/activate", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireBuyer(req, res);
  if (!ctx) return;

  const id = Number(req.params.id);
  if (isNaN(id)) {
    fail(res, 400, "Invalid script id");
    return;
  }

  const [script] = await db
    .update(ffaScriptsTable)
    .set({ status: "active", updatedAt: new Date() })
    .where(
      and(
        eq(ffaScriptsTable.id, id),
        eq(ffaScriptsTable.dashboardKeyId, ctx.key.id),
      ),
    )
    .returning();

  if (!script) {
    fail(res, 404, "Script not found");
    return;
  }

  res.json({ ok: true, status: script.status });
});

export default router;
