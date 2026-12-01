CREATE TABLE "product_categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "product_categories_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "product_categories_name_valid" CHECK (btrim("product_categories"."name") <> '' AND length("product_categories"."name") <= 60)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"category_id" uuid,
	"default_unit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "products_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "products_name_valid" CHECK (btrim("products"."name") <> '' AND length("products"."name") <= 200),
	CONSTRAINT "products_default_unit_valid" CHECK ("products"."default_unit" IS NULL OR "products"."default_unit" IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack'))
);
--> statement-breakpoint
CREATE TABLE "purchase_records" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"shopping_item_id" uuid,
	"name" text NOT NULL,
	"purchased_by" uuid NOT NULL,
	"purchased_at" timestamp with time zone NOT NULL,
	"quantity" numeric(12, 3),
	"unit" text,
	"total_price" numeric(14, 2),
	"currency" char(3),
	"idempotency_key" text NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_records_family_idempotency_unique" UNIQUE("family_id","idempotency_key"),
	CONSTRAINT "purchase_records_quantity_positive" CHECK ("purchase_records"."quantity" IS NULL OR "purchase_records"."quantity" > 0),
	CONSTRAINT "purchase_records_unit_valid" CHECK ("purchase_records"."unit" IS NULL OR "purchase_records"."unit" IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack')),
	CONSTRAINT "purchase_records_price_non_negative" CHECK ("purchase_records"."total_price" IS NULL OR "purchase_records"."total_price" >= 0),
	CONSTRAINT "purchase_records_cancellation_consistent" CHECK (("purchase_records"."cancelled_at" IS NULL) = ("purchase_records"."cancelled_by" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "shopping_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"list_id" uuid NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"name" text NOT NULL,
	"quantity" numeric(12, 3) DEFAULT '1' NOT NULL,
	"unit" text,
	"note" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_by" uuid NOT NULL,
	"purchased_by" uuid,
	"purchased_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "shopping_items_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "shopping_items_family_idempotency_unique" UNIQUE("family_id","idempotency_key"),
	CONSTRAINT "shopping_items_name_valid" CHECK (btrim("shopping_items"."name") <> '' AND length("shopping_items"."name") <= 200),
	CONSTRAINT "shopping_items_note_length" CHECK ("shopping_items"."note" IS NULL OR length("shopping_items"."note") <= 1000),
	CONSTRAINT "shopping_items_quantity_positive" CHECK ("shopping_items"."quantity" > 0),
	CONSTRAINT "shopping_items_unit_valid" CHECK ("shopping_items"."unit" IS NULL OR "shopping_items"."unit" IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack')),
	CONSTRAINT "shopping_items_status_valid" CHECK ("shopping_items"."status" IN ('ACTIVE', 'PURCHASED', 'CANCELLED')),
	CONSTRAINT "shopping_items_purchase_consistent" CHECK (("shopping_items"."status" = 'PURCHASED') = ("shopping_items"."purchased_at" IS NOT NULL AND "shopping_items"."purchased_by" IS NOT NULL)),
	CONSTRAINT "shopping_items_version_positive" CHECK ("shopping_items"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "shopping_lists" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "shopping_lists_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "shopping_lists_title_valid" CHECK (btrim("shopping_lists"."title") <> '' AND length("shopping_lists"."title") <= 100),
	CONSTRAINT "shopping_lists_status_valid" CHECK ("shopping_lists"."status" IN ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "shopping_lists_version_positive" CHECK ("shopping_lists"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "shopping_template_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"name" text NOT NULL,
	"quantity" numeric(12, 3) DEFAULT '1' NOT NULL,
	"unit" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "shopping_template_items_name_valid" CHECK (btrim("shopping_template_items"."name") <> '' AND length("shopping_template_items"."name") <= 200),
	CONSTRAINT "shopping_template_items_quantity_positive" CHECK ("shopping_template_items"."quantity" > 0),
	CONSTRAINT "shopping_template_items_unit_valid" CHECK ("shopping_template_items"."unit" IS NULL OR "shopping_template_items"."unit" IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack'))
);
--> statement-breakpoint
CREATE TABLE "shopping_templates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "shopping_templates_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "shopping_templates_name_valid" CHECK (btrim("shopping_templates"."name") <> '' AND length("shopping_templates"."name") <= 100)
);
--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_fk" FOREIGN KEY ("family_id","category_id") REFERENCES "public"."product_categories"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_records" ADD CONSTRAINT "purchase_records_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_records" ADD CONSTRAINT "purchase_records_purchased_by_users_id_fk" FOREIGN KEY ("purchased_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_records" ADD CONSTRAINT "purchase_records_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_records" ADD CONSTRAINT "purchase_records_item_fk" FOREIGN KEY ("family_id","shopping_item_id") REFERENCES "public"."shopping_items"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_purchased_by_users_id_fk" FOREIGN KEY ("purchased_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_list_fk" FOREIGN KEY ("family_id","list_id") REFERENCES "public"."shopping_lists"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_product_fk" FOREIGN KEY ("family_id","product_id") REFERENCES "public"."products"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_category_fk" FOREIGN KEY ("family_id","category_id") REFERENCES "public"."product_categories"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_lists" ADD CONSTRAINT "shopping_lists_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_lists" ADD CONSTRAINT "shopping_lists_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_template_items" ADD CONSTRAINT "shopping_template_items_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_template_items" ADD CONSTRAINT "shopping_template_items_template_fk" FOREIGN KEY ("family_id","template_id") REFERENCES "public"."shopping_templates"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_template_items" ADD CONSTRAINT "shopping_template_items_product_fk" FOREIGN KEY ("family_id","product_id") REFERENCES "public"."products"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_template_items" ADD CONSTRAINT "shopping_template_items_category_fk" FOREIGN KEY ("family_id","category_id") REFERENCES "public"."product_categories"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_templates" ADD CONSTRAINT "shopping_templates_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_templates" ADD CONSTRAINT "shopping_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_categories_family_name_active_unique" ON "product_categories" USING btree ("family_id",lower("name")) WHERE "product_categories"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "products_family_normalized_name_active_unique" ON "products" USING btree ("family_id","normalized_name") WHERE "products"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_records_item_active_unique" ON "purchase_records" USING btree ("shopping_item_id") WHERE "purchase_records"."cancelled_at" IS NULL;--> statement-breakpoint
CREATE INDEX "purchase_records_family_purchased_idx" ON "purchase_records" USING btree ("family_id","purchased_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "shopping_items_list_status_created_idx" ON "shopping_items" USING btree ("list_id","status","created_at");--> statement-breakpoint
CREATE INDEX "shopping_items_family_created_idx" ON "shopping_items" USING btree ("family_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "shopping_lists_family_status_updated_idx" ON "shopping_lists" USING btree ("family_id","status","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "shopping_template_items_template_idx" ON "shopping_template_items" USING btree ("template_id","sort_order");--> statement-breakpoint
CREATE INDEX "shopping_templates_family_idx" ON "shopping_templates" USING btree ("family_id");