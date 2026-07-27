import type { Request, Response } from "express";
import crypto from "node:crypto";
import { eq, and, gt, count, gte, lte } from "drizzle-orm";
import rateLimit from "express-rate-limit";
import {
  db,
  dashboardKeysTable,
  dashboardSessionsTable,
  loginAttemptsTable,
} from "@workspace/db";
import { generateDashboardKey as genDashboardKey } from "./keys";

// Admin dashboard key is loaded from a server-side secret (never exposed to the client).
export const ADMIN_KEY = process.env.ADMIN_KEY ?? process.env.DASHBOARD_KEY;
if (!ADMIN_KEY) {
  throw new Error("ADMIN_KEY (or DASHBOARD_KEY) environment variable must be set");
}
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;
export const SESSION_DURATION_HOURS = 24 * 7; // 7 days

export function createDashboardLoginRateLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // 10 attempts per IP per window
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => getClientIp(req),
    handler: (_req: Request, res: Response) => {
      res.status(429).json({ error: "Too many login attempts, try again later" });
    },
    skip: (_req: Request, res: Response) => res.statusCode < 400,
  });
}

export function getDashboardBearer(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth) return undefined;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}

export function getDashboardCookie(req: Request): string | undefined {
  const c = (req as Request & { cookies?: Record<string, string> }).cookies?.["luarguard_session"];
  return typeof c === "string" ? c : undefined;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "unknown";
}

export { genDashboardKey as generateDashboardKey };

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function isLockedOut(key: string, ip: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - LOCKOUT_MINUTES * 60 * 1000);
  const [{ total }] = await db
    .select({ total: count() })
    .from(loginAttemptsTable)
    .where(
      and(
        eq(loginAttemptsTable.key, key),
        eq(loginAttemptsTable.success, false),
        gte(loginAttemptsTable.createdAt, windowStart),
      ),
    );
  return total >= MAX_FAILED_ATTEMPTS;
}

export async function recordLoginAttempt(key: string, ip: string, success: boolean): Promise<void> {
  await db.insert(loginAttemptsTable).values({ key, ip, success });
}

export async function cleanupOldAttempts(): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await db.delete(loginAttemptsTable).where(lte(loginAttemptsTable.createdAt, cutoff));
}

export async function findDashboardKey(key: string): Promise<typeof dashboardKeysTable.$inferSelect | null> {
  if (key === ADMIN_KEY) {
    // Hard-coded admin key is always valid. We don't store it in the DB.
    return null;
  }
  const [row] = await db.select().from(dashboardKeysTable).where(eq(dashboardKeysTable.key, key));
  return row ?? null;
}

export async function markDashboardKeyUsed(
  keyId: number,
  guildId?: string | null,
): Promise<void> {
  await db
    .update(dashboardKeysTable)
    .set({ usedAt: new Date(), usedByGuildId: guildId ?? null })
    .where(eq(dashboardKeysTable.id, keyId));
}

export async function createDashboardSession(
  keyId: number | null,
  role: "admin" | "buyer",
): Promise<typeof dashboardSessionsTable.$inferSelect> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_HOURS * 60 * 60 * 1000);
  const [session] = await db
    .insert(dashboardSessionsTable)
    .values({ token, keyId, role, expiresAt })
    .returning();
  return session;
}

export async function requireDashboardSession(
  req: Request,
  res: Response,
): Promise<{
  session: typeof dashboardSessionsTable.$inferSelect;
  key: typeof dashboardKeysTable.$inferSelect | null;
} | null> {
  const token = getDashboardCookie(req) ?? getDashboardBearer(req);
  if (!token) {
    res.status(401).json({ error: "Missing Authorization header" });
    return null;
  }

  const [session] = await db
    .select()
    .from(dashboardSessionsTable)
    .where(and(eq(dashboardSessionsTable.token, token), gt(dashboardSessionsTable.expiresAt, new Date())));

  if (!session) {
    res.status(401).json({ error: "Invalid or expired session" });
    return null;
  }

  let key: typeof dashboardKeysTable.$inferSelect | null = null;
  if (session.keyId != null) {
    const [keyRow] = await db
      .select()
      .from(dashboardKeysTable)
      .where(eq(dashboardKeysTable.id, session.keyId));
    key = keyRow ?? null;
    // If the underlying key was revoked or expired, invalidate the session.
    if (key && (key.status === "revoked" || key.expiresAt <= new Date())) {
      await db.delete(dashboardSessionsTable).where(eq(dashboardSessionsTable.id, session.id));
      res.status(401).json({
        error: key.status === "revoked" ? "Key has been revoked" : "Key has expired",
      });
      return null;
    }
  }

  return { session, key };
}

export async function requireAdmin(req: Request, res: Response): Promise<boolean> {
  const ctx = await requireDashboardSession(req, res);
  if (!ctx) return false;
  if (ctx.session.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return false;
  }
  return true;
}

export async function requireAdminSession(req: Request, res: Response): Promise<{
  session: typeof dashboardSessionsTable.$inferSelect;
  key: typeof dashboardKeysTable.$inferSelect | null;
} | null> {
  const ctx = await requireDashboardSession(req, res);
  if (!ctx) return null;
  if (ctx.session.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return null;
  }
  return ctx;
}

export async function requireBuyer(req: Request, res: Response): Promise<{
  session: typeof dashboardSessionsTable.$inferSelect;
  key: typeof dashboardKeysTable.$inferSelect;
} | null> {
  const ctx = await requireDashboardSession(req, res);
  if (!ctx) return null;
  if (ctx.session.role !== "buyer" || !ctx.key) {
    res.status(403).json({ error: "Buyer access required" });
    return null;
  }
  return ctx as { session: typeof dashboardSessionsTable.$inferSelect; key: typeof dashboardKeysTable.$inferSelect };
}
