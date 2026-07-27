import { Router, type IRouter, type Request, type Response } from "express";
import { eq, sql, and } from "drizzle-orm";
import crypto from "node:crypto";
import { db, freeTrialsTable, panelsTable, licenseKeysTable } from "@workspace/db";
import { generateLicenseKey, generatePanelLoaderHash } from "../lib/keys";
import { addSevenDays, addTwentyFourHours } from "../lib/time";
import {
  createFreeRateLimiter,
  FREE_LIMITS,
  getClientIp,
  getUserAgent,
  requireActiveTrial,
  canCreateFreeKey,
  canCreateFreePanel,
  recordFreeKeyCreation,
  recordFreePanelCreation,
  incrementAbuseScore,
  evaluateAbuseAndMaybeSuspend,
} from "../lib/freeAbuse";
import { getBearerToken } from "../lib/auth";

const router: IRouter = Router();

function generateFreeToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

// Strict rate limits for all free endpoints (per IP).
const freeRateLimiter = createFreeRateLimiter(15 * 60 * 1000, 20, "Too many free-plan requests from this IP");
const freeKeyLimiter = createFreeRateLimiter(60 * 60 * 1000, 5, "Too many free key attempts from this IP");
const freePanelLimiter = createFreeRateLimiter(60 * 60 * 1000, 5, "Too many free panel attempts from this IP");
const freeLoginLimiter = createFreeRateLimiter(15 * 60 * 1000, 10, "Too many free login attempts from this IP");

router.use(freeRateLimiter);

async function getTrialFromToken(token: string | undefined, res: Response) {
  if (!token) {
    res.status(401).json({ error: "Missing Authorization header" });
    return null;
  }
  const [trial] = await db.select().from(freeTrialsTable).where(eq(freeTrialsTable.token, token));
  if (!requireActiveTrial(trial, res)) return null;
  return trial;
}

// POST /api/auth/free-login — validate a free-trial key and return a session token
router.post("/auth/free-login", freeLoginLimiter, async (req: Request, res: Response): Promise<void> => {
  const { login_key } = req.body as { login_key?: string };
  if (!login_key || typeof login_key !== "string") {
    res.status(400).json({ error: "login_key is required" });
    return;
  }

  const [trial] = await db
    .select()
    .from(freeTrialsTable)
    .where(eq(freeTrialsTable.loginKey, login_key.trim().toUpperCase()));

  if (!trial) {
    res.status(401).json({ error: "Invalid free-trial key" });
    return;
  }
  if (!requireActiveTrial(trial, res)) return;

  const token = generateFreeToken();
  await db
    .update(freeTrialsTable)
    .set({ token, ipAddress: getClientIp(req), userAgent: getUserAgent(req) })
    .where(eq(freeTrialsTable.guildId, trial.guildId));

  res.json({
    token,
    role: "free_buyer",
    guild_id: trial.guildId,
    login_key: trial.loginKey,
    keys_used: trial.keysUsed,
    keys_max: trial.keysMax,
    panels_used: trial.panelsUsed,
    panels_max: trial.panelsMax,
    daily_keys_used: trial.dailyKeysUsed,
    daily_keys_max: FREE_LIMITS.dailyKeys,
    hourly_keys_used: trial.hourlyKeysUsed,
    hourly_keys_max: FREE_LIMITS.hourlyKeys,
    status: trial.status,
    expires_at: trial.expiresAt,
  });
});

// GET /api/free/status — return keys used / max and panels used / max for the authenticated free trial
router.get("/free/status", async (req: Request, res: Response): Promise<void> => {
  const trial = await getTrialFromToken(getBearerToken(req), res);
  if (!trial) return;

  res.json({
    keys_used: trial.keysUsed,
    keys_max: trial.keysMax,
    panels_used: trial.panelsUsed,
    panels_max: trial.panelsMax,
    daily_keys_used: trial.dailyKeysUsed,
    daily_keys_max: FREE_LIMITS.dailyKeys,
    hourly_keys_used: trial.hourlyKeysUsed,
    hourly_keys_max: FREE_LIMITS.hourlyKeys,
    guild_id: trial.guildId,
    status: trial.status,
    expires_at: trial.expiresAt,
    suspended_until: trial.suspendedUntil?.toISOString() ?? null,
  });
});

// POST /api/free/keys — create a new panel key for an end customer, respecting the free limit
router.post("/free/keys", freeKeyLimiter, async (req: Request, res: Response): Promise<void> => {
  const trial = await getTrialFromToken(getBearerToken(req), res);
  if (!trial) return;

  const { panel_id, duration_days } = req.body as {
    panel_id?: number;
    duration_days?: number;
  };

  if (typeof panel_id !== "number" || isNaN(panel_id)) {
    res.status(400).json({ error: "panel_id is required and must be a number" });
    await incrementAbuseScore(trial.guildId, 1);
    await evaluateAbuseAndMaybeSuspend(trial.guildId);
    return;
  }

  const check = canCreateFreeKey(trial);
  if (!check.ok) {
    res.status(403).json({ error: check.reason });
    await incrementAbuseScore(trial.guildId, 1);
    await evaluateAbuseAndMaybeSuspend(trial.guildId);
    return;
  }

  const [panel] = await db
    .select()
    .from(panelsTable)
    .where(and(eq(panelsTable.id, panel_id), eq(panelsTable.guildId, trial.guildId)));

  if (!panel) {
    res.status(404).json({ error: "Panel not found or not owned by this free trial" });
    await incrementAbuseScore(trial.guildId, 1);
    await evaluateAbuseAndMaybeSuspend(trial.guildId);
    return;
  }

  // Free keys expire after 24 hours by default (or when the trial expires, whichever is sooner).
  const requestedDays = typeof duration_days === "number" && !isNaN(duration_days) ? duration_days : 1;
  const requestedMs = Math.min(requestedDays * 24 * 60 * 60 * 1000, FREE_LIMITS.keyLifetimeDays * 24 * 60 * 60 * 1000);
  const expiresAt = new Date(Math.min(trial.expiresAt.getTime(), Date.now() + requestedMs));

  const [key] = await db
    .insert(licenseKeysTable)
    .values({
      key: generateLicenseKey(),
      panelId: panel.id,
      status: "active",
      expiresAt,
      createdBy: `free:${trial.guildId}`,
    })
    .returning();

  await recordFreeKeyCreation(trial.guildId, getClientIp(req), getUserAgent(req));
  await evaluateAbuseAndMaybeSuspend(trial.guildId);

  res.json({
    key: key.key,
    panel_id: panel.id,
    panel_name: panel.name,
    expires_at: key.expiresAt,
    keys_used: trial.keysUsed + 1,
    keys_max: trial.keysMax,
    daily_keys_used: Math.min(trial.dailyKeysUsed + 1, FREE_LIMITS.dailyKeys),
    daily_keys_max: FREE_LIMITS.dailyKeys,
    hourly_keys_used: Math.min(trial.hourlyKeysUsed + 1, FREE_LIMITS.hourlyKeys),
    hourly_keys_max: FREE_LIMITS.hourlyKeys,
  });
});

// GET /api/free/panels — list panels available to the free trial's guild
router.get("/free/panels", async (req: Request, res: Response): Promise<void> => {
  const trial = await getTrialFromToken(getBearerToken(req), res);
  if (!trial) return;

  const panels = await db
    .select({ id: panelsTable.id, name: panelsTable.name, status: panelsTable.status, guildId: panelsTable.guildId })
    .from(panelsTable)
    .where(eq(panelsTable.guildId, trial.guildId))
    .orderBy(panelsTable.createdAt);

  res.json({ panels, max_panels: FREE_LIMITS.maxPanels });
});

// POST /api/free/panels — create a new panel for the free trial, respecting the 1-panel limit
router.post("/free/panels", freePanelLimiter, async (req: Request, res: Response): Promise<void> => {
  const trial = await getTrialFromToken(getBearerToken(req), res);
  if (!trial) return;

  const { name, description } = req.body as { name?: string; description?: string };
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "name is required" });
    await incrementAbuseScore(trial.guildId, 1);
    await evaluateAbuseAndMaybeSuspend(trial.guildId);
    return;
  }

  const check = canCreateFreePanel(trial);
  if (!check.ok) {
    res.status(403).json({ error: check.reason });
    await incrementAbuseScore(trial.guildId, 1);
    await evaluateAbuseAndMaybeSuspend(trial.guildId);
    return;
  }

  const trimmedName = name.trim();
  const existing = await db
    .select()
    .from(panelsTable)
    .where(eq(panelsTable.name, trimmedName))
    .then((rows) => rows[0]);
  if (existing) {
    res.status(409).json({ error: "A panel with that name already exists" });
    return;
  }

  const [panel] = await db
    .insert(panelsTable)
    .values({
      name: trimmedName,
      description: description && typeof description === "string" ? description.trim() : undefined,
      guildId: trial.guildId,
      status: "active",
      loaderHash: generatePanelLoaderHash(),
    })
    .returning();

  await recordFreePanelCreation(trial.guildId, getClientIp(req), getUserAgent(req));

  res.json({
    id: panel.id,
    name: panel.name,
    description: panel.description,
    guild_id: panel.guildId,
    panels_used: trial.panelsUsed + 1,
    panels_max: FREE_LIMITS.maxPanels,
  });
});

export default router;
