import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { dashboardKeysTable } from "./dashboardKeys";

export const ffaScriptsTable = pgTable("ffa_scripts", {
  id: serial("id").primaryKey(),
  dashboardKeyId: integer("dashboard_key_id")
    .notNull()
    .references(() => dashboardKeysTable.id, { onDelete: "cascade" }),
  hash: text("hash").notNull().unique(), // 32-char hex public hash used in loader URL
  luaScript: text("lua_script"), // obfuscated Lua source
  status: text("status").notNull().default("active"), // active | killed
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertFfaScriptSchema = createInsertSchema(ffaScriptsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertFfaScript = z.infer<typeof insertFfaScriptSchema>;
export type FfaScript = typeof ffaScriptsTable.$inferSelect;
