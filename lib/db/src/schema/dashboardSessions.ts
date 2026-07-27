import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { dashboardKeysTable } from "./dashboardKeys";

export const dashboardSessionsTable = pgTable("dashboard_sessions", {
  id: serial("id").primaryKey(),
  token: text("token").notNull().unique(),
  // Null when the session was created with the hard-coded admin key, so there
  // is no row in dashboard_keys to reference.
  keyId: integer("key_id").references(() => dashboardKeysTable.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // "admin" or "buyer"
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertDashboardSessionSchema = createInsertSchema(dashboardSessionsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertDashboardSession = z.infer<typeof insertDashboardSessionSchema>;
export type DashboardSession = typeof dashboardSessionsTable.$inferSelect;
