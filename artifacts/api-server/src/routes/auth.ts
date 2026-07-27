import { Router, type IRouter, type Request, type Response } from "express";
import { eq, and, gt, desc } from "drizzle-orm";
import { db, buyerSessionsTable, usersTable, panelsTable } from "@workspace/db";

const router: IRouter = Router();

// POST /api/auth/exchange — validate a magic-link token and return the buyer profile
router.post("/auth/exchange", async (req: Request, res: Response): Promise<void> => {
  const { token } = req.body as { token?: string };
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "token is required" });
    return;
  }

  const [session] = await db
    .select()
    .from(buyerSessionsTable)
    .where(and(eq(buyerSessionsTable.token, token), gt(buyerSessionsTable.expiresAt, new Date())));

  if (!session) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  const userRecords = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.discordUserId, session.discordUserId))
    .orderBy(desc(usersTable.createdAt));

  const panels = await Promise.all(
    userRecords.map(async (user) => {
      const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, user.panelId));
      if (!panel) return null;
      return {
        panel,
        user: {
          id: user.id,
          status: user.status,
          hwid: user.hwid,
          expiresAt: user.expiresAt,
          createdAt: user.createdAt,
        },
      };
    }),
  );

  res.json({
    discord_user_id: session.discordUserId,
    token: session.token,
    expires_at: session.expiresAt,
    panels: panels.filter(Boolean),
  });
});

export default router;
