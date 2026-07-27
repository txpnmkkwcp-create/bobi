import type { Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { eq, sql, and, gt, lte } from "drizzle-orm";
import { db, freeTrialsTable } from "@workspace/db";

export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "unknown";
}

export function getUserAgent(req: Request): string {
  return (req.headers["user-agent"] as string) ?? "unknown";
}

export function createFreeRateLimiter(
  windowMs: number,
  maxRequests: number,
  message: string,
) {
  return rateLimit({
    windowMs,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => getClientIp(req),
    handler: (_req: Request, res: Response) => {
      res.status(429).json({ error: message });
    },
  });
}

export const FREE_LIMITS = {
  dailyKeys: 3,
  hourlyKeys: 1,
  maxPanels: 1,
  keyLifetimeDays: 1,
  // Forgiveness: reduce abuse score every 24h.
  abuseScoreDecayHours: 24,
  abuseScoreThreshold: 5,
  abuseSuspensionHours: 24,
};

export function isTrialSuspended(trial: typeof freeTrialsTable.$inferSelect): boolean {
  if (trial.status === "suspended") return true;
  if (trial.suspendedUntil && new Date() < trial.suspendedUntil) return true;
  return false;
}

export function requireActiveTrial(
  trial: typeof freeTrialsTable.$inferSelect | undefined,
  res: Response,
): trial is typeof freeTrialsTable.$inferSelect {
  if (!trial) {
    res.status(401).json({ error: "Invalid or expired token" });
    return false;
  }
  if (trial.status === "expired") {
    res.status(403).json({ error: "Free trial has expired" });
    return false;
  }
  if (isTrialSuspended(trial)) {
    res.status(403).json({
      error: "Free trial suspended",
      suspended_until: trial.suspendedUntil?.toISOString() ?? null,
    });
    return false;
  }
  return true;
}

export function resetRollingWindows(trial: typeof freeTrialsTable.$inferSelect): {
  dailyKeysUsed: number;
  hourlyKeysUsed: number;
  lastDailyResetAt: Date;
  lastHourlyResetAt: Date;
} {
  const now = new Date();
  const lastDaily = trial.lastDailyResetAt ? new Date(trial.lastDailyResetAt) : new Date(0);
  const lastHourly = trial.lastHourlyResetAt ? new Date(trial.lastHourlyResetAt) : new Date(0);

  const oneDayMs = 24 * 60 * 60 * 1000;
  const oneHourMs = 60 * 60 * 1000;

  return {
    dailyKeysUsed: now.getTime() - lastDaily.getTime() >= oneDayMs ? 0 : trial.dailyKeysUsed,
    hourlyKeysUsed: now.getTime() - lastHourly.getTime() >= oneHourMs ? 0 : trial.hourlyKeysUsed,
    lastDailyResetAt: now.getTime() - lastDaily.getTime() >= oneDayMs ? now : lastDaily,
    lastHourlyResetAt: now.getTime() - lastHourly.getTime() >= oneHourMs ? now : lastHourly,
  };
}

export function canCreateFreeKey(
  trial: typeof freeTrialsTable.$inferSelect,
): { ok: true } | { ok: false; reason: string } {
  if (isTrialSuspended(trial)) {
    return { ok: false, reason: "Free trial is suspended" };
  }
  const windows = resetRollingWindows(trial);
  if (windows.dailyKeysUsed >= FREE_LIMITS.dailyKeys) {
    return { ok: false, reason: "Daily free key limit reached" };
  }
  if (windows.hourlyKeysUsed >= FREE_LIMITS.hourlyKeys) {
    return { ok: false, reason: "Hourly free key limit reached" };
  }
  if (trial.keysUsed >= trial.keysMax) {
    return { ok: false, reason: "Free trial key limit reached" };
  }
  return { ok: true };
}

export function canCreateFreePanel(
  trial: typeof freeTrialsTable.$inferSelect,
): { ok: true } | { ok: false; reason: string } {
  if (isTrialSuspended(trial)) {
    return { ok: false, reason: "Free trial is suspended" };
  }
  if (trial.panelsUsed >= FREE_LIMITS.maxPanels) {
    return { ok: false, reason: "Free panel limit reached" };
  }
  return { ok: true };
}

export async function recordFreeKeyCreation(
  guildId: string,
  ip: string,
  userAgent: string,
): Promise<void> {
  const now = new Date();
  await db
    .update(freeTrialsTable)
    .set({
      keysUsed: sql`${freeTrialsTable.keysUsed} + 1`,
      dailyKeysUsed: sql`${freeTrialsTable.dailyKeysUsed} + 1`,
      hourlyKeysUsed: sql`${freeTrialsTable.hourlyKeysUsed} + 1`,
      lastKeyCreatedAt: now,
      ipAddress: ip,
      userAgent,
      lastDailyResetAt: now,
      lastHourlyResetAt: now,
    })
    .where(eq(freeTrialsTable.guildId, guildId));
}

export async function recordFreePanelCreation(
  guildId: string,
  ip: string,
  userAgent: string,
): Promise<void> {
  await db
    .update(freeTrialsTable)
    .set({
      panelsUsed: sql`${freeTrialsTable.panelsUsed} + 1`,
      ipAddress: ip,
      userAgent,
    })
    .where(eq(freeTrialsTable.guildId, guildId));
}

export async function incrementAbuseScore(
  guildId: string,
  points: number,
): Promise<void> {
  await db
    .update(freeTrialsTable)
    .set({
      abuseScore: sql`${freeTrialsTable.abuseScore} + ${points}`,
    })
    .where(eq(freeTrialsTable.guildId, guildId));
}

export async function evaluateAbuseAndMaybeSuspend(guildId: string): Promise<void> {
  const [trial] = await db.select().from(freeTrialsTable).where(eq(freeTrialsTable.guildId, guildId));
  if (!trial) return;

  const windows = resetRollingWindows(trial);
  let score = trial.abuseScore;

  // Rapid key generation is a strong abuse signal.
  if (windows.hourlyKeysUsed >= 3) score += 2;
  if (windows.dailyKeysUsed >= 5) score += 2;

  // Decay old abuse score.
  const now = new Date();
  const lastDecay = trial.lastDailyResetAt ? new Date(trial.lastDailyResetAt) : new Date(0);
  const hoursSinceDecay = (now.getTime() - lastDecay.getTime()) / (60 * 60 * 1000);
  const decay = Math.floor(hoursSinceDecay / FREE_LIMITS.abuseScoreDecayHours);
  score = Math.max(0, score - decay);

  if (score >= FREE_LIMITS.abuseScoreThreshold) {
    const suspendedUntil = new Date(now.getTime() + FREE_LIMITS.abuseSuspensionHours * 60 * 60 * 1000);
    await db
      .update(freeTrialsTable)
      .set({ status: "suspended", suspendedUntil, abuseScore: score })
      .where(eq(freeTrialsTable.guildId, guildId));
  } else {
    await db
      .update(freeTrialsTable)
      .set({ abuseScore: score })
      .where(eq(freeTrialsTable.guildId, guildId));
  }
}

export async function claimFreeTrial(
  guildId: string,
  discordUserId: string,
  ip: string,
  userAgent: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const [trial] = await db.select().from(freeTrialsTable).where(eq(freeTrialsTable.guildId, guildId));
  if (!trial) {
    return { ok: false, reason: "No free trial found for this server" };
  }
  if (isTrialSuspended(trial)) {
    return { ok: false, reason: "Free trial is suspended" };
  }
  if (trial.claimedByUserId && trial.claimedByUserId !== discordUserId) {
    return { ok: false, reason: "Free trial already claimed by another Discord account" };
  }
  if (trial.claimedByUserId) {
    return { ok: true };
  }

  // One free trial per Discord user globally.
  const existing = await db
    .select()
    .from(freeTrialsTable)
    .where(and(eq(freeTrialsTable.claimedByUserId, discordUserId), gt(freeTrialsTable.expiresAt, new Date())));
  if (existing.length > 0) {
    return { ok: false, reason: "You already have an active free trial on another server" };
  }

  await db
    .update(freeTrialsTable)
    .set({
      claimedByUserId: discordUserId,
      claimedAt: new Date(),
      ipAddress: ip,
      userAgent,
    })
    .where(eq(freeTrialsTable.guildId, guildId));

  return { ok: true };
}

export async function suspendFreeTrial(guildId: string, hours: number): Promise<void> {
  const until = new Date(Date.now() + hours * 60 * 60 * 1000);
  await db
    .update(freeTrialsTable)
    .set({ status: "suspended", suspendedUntil: until })
    .where(eq(freeTrialsTable.guildId, guildId));
}

export async function expireFreeTrial(guildId: string): Promise<void> {
  await db
    .update(freeTrialsTable)
    .set({ status: "expired" })
    .where(eq(freeTrialsTable.guildId, guildId));
}
