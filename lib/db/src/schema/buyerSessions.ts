import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const buyerSessionsTable = pgTable("buyer_sessions", {
  id: serial("id").primaryKey(),
  token: text("token").notNull().unique(),
  discordUserId: text("discord_user_id").notNull(),
  guildId: text("guild_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertBuyerSessionSchema = createInsertSchema(buyerSessionsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertBuyerSession = z.infer<typeof insertBuyerSessionSchema>;
export type BuyerSession = typeof buyerSessionsTable.$inferSelect;
