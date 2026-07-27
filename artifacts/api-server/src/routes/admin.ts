import { Router, type IRouter, type Request, type Response } from "express";
import { eq, and, gt } from "drizzle-orm";
import crypto from "node:crypto";
import { db, adminSessionsTable, licenseKeysTable, panelsTable } from "@workspace/db";
import { generateLicenseKey } from "../lib/keys";
import { addThirtyDays } from "../lib/time";
import { createDashboardLoginRateLimiter } from "../lib/dashboardAuth";

const router: IRouter = Router();

const ADMIN_KEY = process.env.ADMIN_KEY;
const loginRateLimiter = createDashboardLoginRateLimiter();

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

// POST /api/admin/login — authenticate an admin and return a session token
router.post("/admin/login", loginRateLimiter, async (req: Request, res: Response): Promise<void> => {
  if (!ADMIN_KEY) {
    fail(res, 500, "Admin key not configured on server");
    return;
  }

  const { password } = req.body as { password?: string };
  if (!password || typeof password !== "string") {
    fail(res, 400, "password is required");
    return;
  }

  // Use timing-safe comparison to mitigate timing attacks
  const expected = Buffer.from(ADMIN_KEY, "utf8");
  const provided = Buffer.from(password, "utf8");
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    fail(res, 401, "Invalid password");
    return;
  }

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await db.insert(adminSessionsTable).values({ token, expiresAt });

  res.json({ token, expires_at: expiresAt });
});

// POST /api/admin/logout — revoke the current admin session
router.post("/admin/logout", async (req: Request, res: Response): Promise<void> => {
  const token = (req.headers.authorization ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (token) {
    await db.delete(adminSessionsTable).where(eq(adminSessionsTable.token, token));
  }
  res.json({ ok: true });
});

// GET /api/admin/keys — list all generated license keys
router.get("/admin/keys", async (_req: Request, res: Response): Promise<void> => {
  const keys = await db
    .select()
    .from(licenseKeysTable)
    .orderBy(licenseKeysTable.createdAt);
  res.json({ keys });
});

// POST /api/admin/keys — generate a new license key for a panel
router.post("/admin/keys", async (req: Request, res: Response): Promise<void> => {
  const { panel_id, discord_id } = req.body as { panel_id?: number; discord_id?: string };

  if (typeof panel_id !== "number" || isNaN(panel_id)) {
    fail(res, 400, "panel_id is required");
    return;
  }

  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, panel_id));
  if (!panel) {
    fail(res, 404, "Panel not found");
    return;
  }

  const expiresAt = addThirtyDays();
  const [key] = await db
    .insert(licenseKeysTable)
    .values({
      key: generateLicenseKey(),
      panelId: panel_id,
      status: "active",
      expiresAt,
      createdBy: discord_id ? `admin:discord:${discord_id}` : "admin",
    })
    .returning();

  res.json({ key });
});

// DELETE /api/admin/keys/:id — revoke a key
router.delete("/admin/keys/:id", async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) {
    fail(res, 400, "Invalid key id");
    return;
  }

  const [updated] = await db
    .update(licenseKeysTable)
    .set({ status: "revoked" })
    .where(eq(licenseKeysTable.id, id))
    .returning();

  if (!updated) {
    fail(res, 404, "Key not found");
    return;
  }

  res.json({ ok: true });
});

export default router;
