-- Keeps updated_at current on the finance and notes tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER expense_categories_set_updated_at BEFORE UPDATE ON "expense_categories"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER expenses_set_updated_at BEFORE UPDATE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER budgets_set_updated_at BEFORE UPDATE ON "budgets"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER notes_set_updated_at BEFORE UPDATE ON "notes"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
-- The activity history is append-only for the application (FR-ACT-02).
REVOKE UPDATE, DELETE, TRUNCATE ON "activity_logs" FROM familyhub_app;
