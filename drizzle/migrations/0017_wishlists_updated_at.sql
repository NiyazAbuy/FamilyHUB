-- Keeps updated_at current on the wishlist tables (see 0001_updated_at_trigger.sql).
CREATE TRIGGER wishlists_set_updated_at BEFORE UPDATE ON "wishlists"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER wishlist_items_set_updated_at BEFORE UPDATE ON "wishlist_items"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
