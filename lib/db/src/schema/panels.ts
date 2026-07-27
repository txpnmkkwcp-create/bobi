import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const panelsTable = pgTable("panels", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  guildId: text("guild_id"), // Discord server where the panel was created
  luaScript: text("lua_script"), // raw Lua source stored per panel; served by loader
  // Discord embed location for /panel command
  discordMessageId: text("discord_message_id"),
  discordChannelId: text("discord_channel_id"),
  buyerRoleId: text("buyer_role_id"), // Discord role granted by "Get Role" button
  loaderHash: text("loader_hash").unique(), // unique 32-char hex hash used in the /files/v4/loaders/:hash.lua URL
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertPanelSchema = createInsertSchema(panelsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertPanel = z.infer<typeof insertPanelSchema>;
export type Panel = typeof panelsTable.$inferSelect;
