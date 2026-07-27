import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, licenseKeysTable } from "@workspace/db";
import { adminMiddleware } from "../lib/auth";

const router: IRouter = Router();


// GET /api/keys — list all keys (optionally filtered by ?status=)
router.get("/keys", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const { status } = req.query as { status?: string };

  const keys = status
    ? await db
        .select()
        .from(licenseKeysTable)
        .where(eq(licenseKeysTable.status, status))
        .orderBy(licenseKeysTable.createdAt)
    : await db.select().from(licenseKeysTable).orderBy(licenseKeysTable.createdAt);

  res.json(keys);
});

// DELETE /api/keys/:id — revoke a key (set status → "revoked")
router.delete("/keys/:id", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid key id" }); return; }

  const [updated] = await db
    .update(licenseKeysTable)
    .set({ status: "revoked" })
    .where(eq(licenseKeysTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "Key not found" }); return; }

  res.json(updated);
});

export default router;
