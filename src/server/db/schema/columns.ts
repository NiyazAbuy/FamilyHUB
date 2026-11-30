import { sql } from "drizzle-orm";
import { timestamp, uuid } from "drizzle-orm/pg-core";

// Time-ordered UUID primary key (PostgreSQL 18 built-in `uuidv7()`).
export const primaryId = () =>
  uuid("id")
    .primaryKey()
    .default(sql`uuidv7()`);

// All timestamps are stored as UTC `timestamptz`.
export const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const createdAt = () => timestamptz("created_at").notNull().defaultNow();

// Maintained by the `set_updated_at` trigger (see the custom migration).
export const updatedAt = () => timestamptz("updated_at").notNull().defaultNow();
