-- Keeps updated_at current on the shopping tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER product_categories_set_updated_at BEFORE UPDATE ON "product_categories"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER products_set_updated_at BEFORE UPDATE ON "products"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER shopping_lists_set_updated_at BEFORE UPDATE ON "shopping_lists"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER shopping_items_set_updated_at BEFORE UPDATE ON "shopping_items"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER shopping_templates_set_updated_at BEFORE UPDATE ON "shopping_templates"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
