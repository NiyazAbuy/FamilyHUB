import { pgTable, text } from "drizzle-orm/pg-core";

import { timestamptz } from "./columns";

// Liveness of background services: the worker updates its row every tick and
// the backup service after every successful backup. Read by /api/v1/health.
export const serviceHeartbeats = pgTable("service_heartbeats", {
  name: text("name").primaryKey(),
  beatAt: timestamptz("beat_at").notNull(),
});
