import { Router, type IRouter, type Request, type Response } from "express";
import { eq, desc } from "drizzle-orm";
import { db, executionsTable } from "@workspace/db";
import { adminMiddleware } from "../lib/auth";

const router: IRouter = Router();


// GET /api/executions — list all executions, newest first (max 500)
router.get("/executions", adminMiddleware(), async (req: Request, res: Response): Promise<void> => {
  const { panelId } = req.query as { panelId?: string };

  const rows = panelId
    ? await db
        .select()
        .from(executionsTable)
        .where(eq(executionsTable.panelId, Number(panelId)))
        .orderBy(desc(executionsTable.createdAt))
        .limit(500)
    : await db
        .select()
        .from(executionsTable)
        .orderBy(desc(executionsTable.createdAt))
        .limit(500);

  res.json(rows);
});

export default router;
