-- Keeps updated_at current on product_barcodes (see 0001_updated_at_trigger.sql).
CREATE TRIGGER product_barcodes_set_updated_at BEFORE UPDATE ON "product_barcodes"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
