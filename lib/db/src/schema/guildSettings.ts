import { pgTable, integer, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const guildSettingsTable = pgTable("guild_settings", {
  guildId: text("guild_id").primaryKey(),
  logWebhookUrl: text("log_webhook_url"),
  buyerRoleId: text("buyer_role_id"),
  whitelistMessageChannelId: text("whitelist_message_channel_id"),
  botJoinedAt: timestamp("bot_joined_at", { withTimezone: true }),
  lastValidLoginAt: timestamp("last_valid_login_at", { withTimezone: true }),
  dashboardKeyId: integer("dashboard_key_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertGuildSettingsSchema = createInsertSchema(guildSettingsTable).omit({
  createdAt: true,
  updatedAt: true,
});

export const updateGuildSettingsSchema = insertGuildSettingsSchema.partial();

export type InsertGuildSettings = z.infer<typeof insertGuildSettingsSchema>;
export type GuildSettings = typeof guildSettingsTable.$inferSelect;
