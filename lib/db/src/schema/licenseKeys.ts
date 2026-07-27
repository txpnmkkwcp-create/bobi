import { pgTable, integer, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { panelsTable } from "./panels";
import { dashboardKeysTable } from "./dashboardKeys";

export const licenseKeysTable = pgTable("license_keys", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  panelId: integer("panel_id")
    .notNull()
    .references(() => panelsTable.id, { onDelete: "cascade" }),
  // Dashboard key (reseller plan) that created this license key. Null when
  // created by the hard-coded admin or legacy flows.
  dashboardKeyId: integer("dashboard_key_id").references(() => dashboardKeysTable.id, { onDelete: "set null" }),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  redeemedBy: text("redeemed_by"),
  redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
  createdBy: text("created_by").notNull(),
});

export const insertLicenseKeySchema = createInsertSchema(licenseKeysTable).omit({
  id: true,
  createdAt: true,
  redeemedAt: true,
});

export type InsertLicenseKey = z.infer<typeof insertLicenseKeySchema>;
export type LicenseKey = typeof licenseKeysTable.$inferSelect;
