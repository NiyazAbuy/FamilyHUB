-- Keeps updated_at current on the inventory tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER inventory_lots_set_updated_at BEFORE UPDATE ON "inventory_lots"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER inventory_settings_set_updated_at BEFORE UPDATE ON "inventory_settings"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
-- The inventory ledger is append-only for the application: operations and
-- movements are never changed or removed, so balances can always be audited.
REVOKE UPDATE, DELETE, TRUNCATE ON "inventory_operations", "inventory_movements" FROM familyhub_app;
