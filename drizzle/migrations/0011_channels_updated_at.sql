-- Keeps updated_at current on the channel tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER telegram_connections_set_updated_at BEFORE UPDATE ON "telegram_connections"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER push_subscriptions_set_updated_at BEFORE UPDATE ON "push_subscriptions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER notification_preferences_set_updated_at BEFORE UPDATE ON "notification_preferences"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER notification_deliveries_set_updated_at BEFORE UPDATE ON "notification_deliveries"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
