import { pgTable, text, timestamp, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { dashboardKeysTable } from "./dashboardKeys";

export const FREE_TRIAL_STATUS = ["active", "suspended", "expired"] as const;
export type FreeTrialStatus = (typeof FREE_TRIAL_STATUS)[number];

export const freeTrialsTable = pgTable("free_trials", {
  guildId: text("guild_id").primaryKey(),
  loginKey: text("login_key").notNull().unique(),
  dashboardKeyId: integer("dashboard_key_id").references(() => dashboardKeysTable.id, { onDelete: "cascade" }),
  token: text("token"),
  // Abuse-prevention: bind trial to one Discord account and one IP.
  claimedByUserId: text("claimed_by_user_id"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  // Usage counters
  keysUsed: integer("keys_used").notNull().default(0),
  keysMax: integer("keys_max").notNull().default(75),
  panelsUsed: integer("panels_used").notNull().default(0),
  panelsMax: integer("panels_max").notNull().default(2),
  // Rolling windows for key creation (anti-mass-generation)
  dailyKeysUsed: integer("daily_keys_used").notNull().default(0),
  lastDailyResetAt: timestamp("last_daily_reset_at", { withTimezone: true }).defaultNow(),
  hourlyKeysUsed: integer("hourly_keys_used").notNull().default(0),
  lastHourlyResetAt: timestamp("last_hourly_reset_at", { withTimezone: true }).defaultNow(),
  lastKeyCreatedAt: timestamp("last_key_created_at", { withTimezone: true }),
  // Abuse score / suspension
  abuseScore: integer("abuse_score").notNull().default(0),
  suspendedUntil: timestamp("suspended_until", { withTimezone: true }),
  // Soft-delete / status
  status: text("status").notNull().default("active"),
  // Guild-ownership binding for duplicate detection
  guildOwnerId: text("guild_owner_id"),
  inviterId: text("inviter_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertFreeTrialSchema = createInsertSchema(freeTrialsTable).omit({
  createdAt: true,
});

export type InsertFreeTrial = z.infer<typeof insertFreeTrialSchema>;
export type FreeTrial = typeof freeTrialsTable.$inferSelect;
