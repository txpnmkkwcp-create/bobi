import { Router, type IRouter } from "express";
import { db, logsTable } from "@workspace/db";
import { desc } from "drizzle-orm";
import { adminMiddleware } from "../lib/auth";

const router: IRouter = Router();


// GET /api/logs — latest 500 audit log entries, newest first
router.get("/logs", adminMiddleware(), async (_req, res) => {
  const logs = await db
    .select()
    .from(logsTable)
    .orderBy(desc(logsTable.createdAt))
    .limit(500);

  res.json(logs);
});

export default router;
