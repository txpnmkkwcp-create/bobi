import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { adminMiddleware } from "../lib/auth";

const router: IRouter = Router();


// GET /api/users — list all whitelisted users
router.get("/users", adminMiddleware(), async (_req: Request, res: Response): Promise<void> => {
  const users = await db.select().from(usersTable).orderBy(usersTable.createdAt);
  res.json(users);
});

// PATCH /api/users/:id — update status or admin note
router.patch("/users/:id", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid user id" }); return; }

  const { status, adminNote, blacklistedReason } = req.body as {
    status?: string;
    adminNote?: string;
    blacklistedReason?: string;
  };

  const [updated] = await db
    .update(usersTable)
    .set({ status, adminNote, blacklistedReason, updatedAt: new Date() })
    .where(eq(usersTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "User not found" }); return; }

  res.json(updated);
});

export default router;
