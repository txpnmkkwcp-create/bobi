import { pgTable, integer, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { panelsTable } from "./panels";

export const PLAN_NAMES = ["free", "basic", "pro", "premium", "enterprise"] as const;
export type PlanName = (typeof PLAN_NAMES)[number];

export const dashboardKeysTable = pgTable("dashboard_keys", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  role: text("role").notNull().default("buyer"), // "admin" or "buyer"
  plan: text("plan").notNull().default("free"), // free, basic, pro, premium, enterprise
  status: text("status").notNull().default("active"), // "active" or "revoked"
  // Optional panel assigned to this dashboard key. When set, the buyer sees
  // this panel's script and status on their dashboard.
  panelId: integer("panel_id").references(() => panelsTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdBy: text("created_by").notNull().default("system"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  usedByGuildId: text("used_by_guild_id"),
});

export const insertDashboardKeySchema = createInsertSchema(dashboardKeysTable).omit({
  id: true,
  createdAt: true,
  revokedAt: true,
});

export type InsertDashboardKey = z.infer<typeof insertDashboardKeySchema>;
export type DashboardKey = typeof dashboardKeysTable.$inferSelect;
