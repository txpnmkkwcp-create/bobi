import type { Request, Response } from "express";
import { eq, and, gt, desc } from "drizzle-orm";
import { db, buyerSessionsTable, usersTable, panelsTable, adminSessionsTable } from "@workspace/db";

export function getBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth) return undefined;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}

export async function requireBuyerSession(req: Request, res: Response): Promise<{
  session: typeof buyerSessionsTable.$inferSelect;
  user: typeof usersTable.$inferSelect;
  panel: typeof panelsTable.$inferSelect;
} | null> {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Missing Authorization header" });
    return null;
  }

  const [session] = await db
    .select()
    .from(buyerSessionsTable)
    .where(and(eq(buyerSessionsTable.token, token), gt(buyerSessionsTable.expiresAt, new Date())));

  if (!session) {
    res.status(401).json({ error: "Invalid or expired session token" });
    return null;
  }

  // Find the most recent active user record for this Discord account.
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.discordUserId, session.discordUserId))
    .orderBy(desc(usersTable.createdAt))
    .limit(1);

  if (!user) {
    res.status(404).json({ error: "No buyer record found for this session" });
    return null;
  }

  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, user.panelId));

  if (!panel) {
    res.status(404).json({ error: "Panel not found" });
    return null;
  }

  return { session, user, panel };
}

export async function requireAdminSession(req: Request, res: Response): Promise<typeof adminSessionsTable.$inferSelect | null> {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Missing Authorization header" });
    return null;
  }

  const [session] = await db
    .select()
    .from(adminSessionsTable)
    .where(and(eq(adminSessionsTable.token, token), gt(adminSessionsTable.expiresAt, new Date())));

  if (!session) {
    res.status(401).json({ error: "Invalid or expired admin session" });
    return null;
  }

  return session;
}

export function adminMiddleware(): (req: Request, res: Response, next: () => void) => void {
  return async (req: Request, res: Response, next: () => void): Promise<void> => {
    const session = await requireAdminSession(req, res);
    if (!session) return;
    next();
  };
}
