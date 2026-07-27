import { Router, type IRouter, type Request, type Response } from "express";
import { eq, gt, and } from "drizzle-orm";
import {
  db,
  dashboardKeysTable,
  dashboardSessionsTable,
} from "@workspace/db";
import {
  ADMIN_KEY,
  isLockedOut,
  recordLoginAttempt,
  cleanupOldAttempts,
  findDashboardKey,
  createDashboardSession,
  requireDashboardSession,
  getClientIp,
  createDashboardLoginRateLimiter,
} from "../lib/dashboardAuth";
import { addThirtyDays } from "../lib/time";

const router: IRouter = Router();

const SESSION_COOKIE_NAME = "luarguard_session";
const SESSION_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days
const IS_PRODUCTION = process.env.NODE_ENV === "production";

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    maxAge: SESSION_COOKIE_MAX_AGE,
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "lax",
  });
}

const loginRateLimiter = createDashboardLoginRateLimiter();

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME);
}

// POST /api/dashboard/auth/login — single login for admins and buyers
router.post("/dashboard/auth/login", loginRateLimiter, async (req: Request, res: Response): Promise<void> => {
  const { key } = req.body as { key?: string };
  const ip = getClientIp(req);

  if (typeof key !== "string" || !key.trim()) {
    fail(res, 400, "Key is required");
    return;
  }

  const normalizedKey = key.trim();

  // Rate-limit failed attempts per key/IP.
  if (await isLockedOut(normalizedKey, ip)) {
    fail(res, 429, "Too many attempts, try again later");
    return;
  }

  await cleanupOldAttempts();

  if (normalizedKey === ADMIN_KEY) {
    await recordLoginAttempt(normalizedKey, ip, true);
    const session = await createDashboardSession(null, "admin");
    setSessionCookie(res, session.token);
    res.json({
      token: session.token,
      role: "admin",
      expires_at: session.expiresAt,
    });
    return;
  }

  const keyRow = await findDashboardKey(normalizedKey);
  if (!keyRow || keyRow.status !== "active" || new Date() > keyRow.expiresAt) {
    await recordLoginAttempt(normalizedKey, ip, false);
    fail(res, 401, "Invalid or expired key");
    return;
  }

  await recordLoginAttempt(normalizedKey, ip, true);
  const session = await createDashboardSession(keyRow.id, "buyer");
  setSessionCookie(res, session.token);
  res.json({
    token: session.token,
    role: "buyer",
    plan: keyRow.plan,
    key_id: keyRow.id,
    expires_at: session.expiresAt,
  });
});

// POST /api/dashboard/auth/logout
router.post("/dashboard/auth/logout", async (req: Request, res: Response): Promise<void> => {
  const token = (req.headers.authorization ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (token) {
    await db.delete(dashboardSessionsTable).where(eq(dashboardSessionsTable.token, token));
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// GET /api/dashboard/auth/me
router.get("/dashboard/auth/me", async (req: Request, res: Response): Promise<void> => {
  const ctx = await requireDashboardSession(req, res);
  if (!ctx) return;

  // Never return the raw key string to the client. Use only the plan/role and
  // metadata so dev tools cannot leak reusable credentials.
  res.json({
    role: ctx.session.role,
    plan: ctx.key?.plan ?? "admin",
    expires_at: ctx.session.expiresAt,
    key: ctx.key
      ? {
          id: ctx.key.id,
          status: ctx.key.status,
          expires_at: ctx.key.expiresAt,
        }
      : null,
  });
});

export default router;
