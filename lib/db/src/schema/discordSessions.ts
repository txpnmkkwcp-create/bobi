import { pgTable, integer, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { dashboardKeysTable } from "./dashboardKeys";

export const discordSessionsTable = pgTable("discord_sessions", {
  id: serial("id").primaryKey(),
  discordUserId: text("discord_user_id").notNull().unique(),
  dashboardKeyId: integer("dashboard_key_id")
    .notNull()
    .references(() => dashboardKeysTable.id, { onDelete: "cascade" }),
  guildId: text("guild_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertDiscordSessionSchema = createInsertSchema(discordSessionsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertDiscordSession = z.infer<typeof insertDiscordSessionSchema>;
export type DiscordSession = typeof discordSessionsTable.$inferSelect;
