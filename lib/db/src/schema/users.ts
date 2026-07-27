import { pgTable, integer, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { panelsTable } from "./panels";
import { licenseKeysTable } from "./licenseKeys";

export const usersTable = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    discordUserId: text("discord_user_id").notNull(),
    guildId: text("guild_id"), // Discord server where the user logged in
    panelId: integer("panel_id")
      .notNull()
      .references(() => panelsTable.id, { onDelete: "cascade" }),
    licenseKeyId: integer("license_key_id")
      .references(() => licenseKeysTable.id, { onDelete: "cascade" }),
    hwid: text("hwid"),
    status: text("status").notNull().default("active"),
    blacklistedReason: text("blacklisted_reason"),
    adminNote: text("admin_note"),
    lastHwidResetAt: timestamp("last_hwid_reset_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    // One user record per Discord account per panel.
    discordPanelIdx: { columns: [table.discordUserId, table.panelId], unique: true },
  }),
);

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
