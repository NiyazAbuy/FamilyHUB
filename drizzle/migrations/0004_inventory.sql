CREATE TABLE "inventory_lots" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity_remaining" numeric(12, 3) NOT NULL,
	"unit" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_on" date,
	"note" text,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "inventory_lots_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "inventory_lots_quantity_non_negative" CHECK ("inventory_lots"."quantity_remaining" >= 0),
	CONSTRAINT "inventory_lots_unit_valid" CHECK ("inventory_lots"."unit" IS NULL OR "inventory_lots"."unit" IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack')),
	CONSTRAINT "inventory_lots_note_length" CHECK ("inventory_lots"."note" IS NULL OR length("inventory_lots"."note") <= 1000),
	CONSTRAINT "inventory_lots_version_positive" CHECK ("inventory_lots"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"type" text NOT NULL,
	"quantity_delta" numeric(12, 3) NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_type_valid" CHECK ("inventory_movements"."type" IN ('IN', 'OUT', 'ADJUSTMENT', 'EXPIRED')),
	CONSTRAINT "inventory_movements_delta_sign" CHECK (("inventory_movements"."type" = 'IN' AND "inventory_movements"."quantity_delta" > 0)
        OR ("inventory_movements"."type" IN ('OUT', 'EXPIRED') AND "inventory_movements"."quantity_delta" < 0)
        OR ("inventory_movements"."type" = 'ADJUSTMENT' AND "inventory_movements"."quantity_delta" <> 0))
);
--> statement-breakpoint
CREATE TABLE "inventory_operations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"type" text NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"idempotency_key" text NOT NULL,
	"purchase_record_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_operations_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "inventory_operations_family_idempotency_unique" UNIQUE("family_id","idempotency_key"),
	CONSTRAINT "inventory_operations_type_valid" CHECK ("inventory_operations"."type" IN ('STOCK_IN', 'CONSUME', 'ADJUST', 'WRITE_OFF')),
	CONSTRAINT "inventory_operations_quantity_non_negative" CHECK ("inventory_operations"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"minimum_quantity" numeric(12, 3) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_settings_family_product_unique" UNIQUE("family_id","product_id"),
	CONSTRAINT "inventory_settings_minimum_non_negative" CHECK ("inventory_settings"."minimum_quantity" >= 0)
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "stock_unit" text;--> statement-breakpoint
ALTER TABLE "purchase_records" ADD CONSTRAINT "purchase_records_family_id_id_unique" UNIQUE("family_id","id");--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_product_fk" FOREIGN KEY ("family_id","product_id") REFERENCES "public"."products"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_operation_fk" FOREIGN KEY ("family_id","operation_id") REFERENCES "public"."inventory_operations"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_lot_fk" FOREIGN KEY ("family_id","lot_id") REFERENCES "public"."inventory_lots"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_operations" ADD CONSTRAINT "inventory_operations_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_operations" ADD CONSTRAINT "inventory_operations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_operations" ADD CONSTRAINT "inventory_operations_product_fk" FOREIGN KEY ("family_id","product_id") REFERENCES "public"."products"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_operations" ADD CONSTRAINT "inventory_operations_purchase_fk" FOREIGN KEY ("family_id","purchase_record_id") REFERENCES "public"."purchase_records"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_settings" ADD CONSTRAINT "inventory_settings_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_settings" ADD CONSTRAINT "inventory_settings_product_fk" FOREIGN KEY ("family_id","product_id") REFERENCES "public"."products"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_lots_family_product_expires_idx" ON "inventory_lots" USING btree ("family_id","product_id","expires_on");--> statement-breakpoint
CREATE INDEX "inventory_lots_family_product_received_idx" ON "inventory_lots" USING btree ("family_id","product_id","received_at");--> statement-breakpoint
CREATE INDEX "inventory_movements_lot_idx" ON "inventory_movements" USING btree ("lot_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_operation_idx" ON "inventory_movements" USING btree ("operation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_operations_purchase_unique" ON "inventory_operations" USING btree ("purchase_record_id") WHERE "inventory_operations"."purchase_record_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inventory_operations_family_product_created_idx" ON "inventory_operations" USING btree ("family_id","product_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_stock_unit_valid" CHECK ("products"."stock_unit" IS NULL OR "products"."stock_unit" IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack'));