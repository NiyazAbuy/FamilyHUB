-- Keeps updated_at current on the calendar tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER events_set_updated_at BEFORE UPDATE ON "events"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER event_exceptions_set_updated_at BEFORE UPDATE ON "event_exceptions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER event_reminders_set_updated_at BEFORE UPDATE ON "event_reminders"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER reminders_set_updated_at BEFORE UPDATE ON "reminders"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
