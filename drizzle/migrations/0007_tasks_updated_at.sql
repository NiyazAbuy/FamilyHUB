-- Keeps updated_at current on the task and outbox tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER task_recurrences_set_updated_at BEFORE UPDATE ON "task_recurrences"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER tasks_set_updated_at BEFORE UPDATE ON "tasks"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER task_checklist_items_set_updated_at BEFORE UPDATE ON "task_checklist_items"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER task_comments_set_updated_at BEFORE UPDATE ON "task_comments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER notification_outbox_set_updated_at BEFORE UPDATE ON "notification_outbox"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
