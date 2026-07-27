import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { panelsTable } from "./panels";

export const executionsTable = pgTable("executions", {
  id: serial("id").primaryKey(),
  panelId: integer("panel_id")
    .notNull()
    .references(() => panelsTable.id, { onDelete: "cascade" }),
  discordUserId: text("discord_user_id").notNull(),
  hwid: text("hwid").notNull(),
  ip: text("ip"),
  status: text("status").notNull().default("allowed"), // "allowed" | "denied"
  reason: text("reason"), // populated when denied (e.g. "hwid_mismatch", "expired", "not_whitelisted")
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertExecutionSchema = createInsertSchema(executionsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertExecution = z.infer<typeof insertExecutionSchema>;
export type Execution = typeof executionsTable.$inferSelect;
