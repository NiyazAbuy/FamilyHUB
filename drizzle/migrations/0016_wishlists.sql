CREATE TABLE "wishlist_item_images" (
	"item_id" uuid PRIMARY KEY NOT NULL,
	"family_id" uuid NOT NULL,
	"image_id" uuid NOT NULL,
	"full" "bytea" NOT NULL,
	"thumb" "bytea" NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"full_bytes" integer NOT NULL,
	"thumb_bytes" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_item_images_size_valid" CHECK ("wishlist_item_images"."width" > 0 AND "wishlist_item_images"."height" > 0 AND "wishlist_item_images"."full_bytes" > 0 AND "wishlist_item_images"."thumb_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "wishlist_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"wishlist_id" uuid NOT NULL,
	"title" text NOT NULL,
	"price" numeric(12, 2),
	"currency" char(3),
	"url" text,
	"comment" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"received_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "wishlist_items_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "wishlist_items_title_valid" CHECK (btrim("wishlist_items"."title") <> '' AND length("wishlist_items"."title") <= 200),
	CONSTRAINT "wishlist_items_price_valid" CHECK ("wishlist_items"."price" IS NULL OR "wishlist_items"."price" >= 0),
	CONSTRAINT "wishlist_items_currency_with_price" CHECK (("wishlist_items"."price" IS NULL) = ("wishlist_items"."currency" IS NULL) AND ("wishlist_items"."currency" IS NULL OR "wishlist_items"."currency" ~ '^[A-Z]{3}$')),
	CONSTRAINT "wishlist_items_url_valid" CHECK ("wishlist_items"."url" IS NULL OR (length("wishlist_items"."url") <= 2000 AND "wishlist_items"."url" ~ '^https?://')),
	CONSTRAINT "wishlist_items_comment_length" CHECK ("wishlist_items"."comment" IS NULL OR length("wishlist_items"."comment") <= 1000),
	CONSTRAINT "wishlist_items_status_valid" CHECK ("wishlist_items"."status" IN ('ACTIVE', 'RECEIVED')),
	CONSTRAINT "wishlist_items_version_positive" CHECK ("wishlist_items"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "wishlist_reservations" (
	"item_id" uuid PRIMARY KEY NOT NULL,
	"family_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wishlists" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"owner_user_id" uuid,
	"person_name" text,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "wishlists_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "wishlists_owner_xor_person" CHECK (("wishlists"."owner_user_id" IS NULL) <> ("wishlists"."person_name" IS NULL)),
	CONSTRAINT "wishlists_person_name_valid" CHECK ("wishlists"."person_name" IS NULL OR (btrim("wishlists"."person_name") <> '' AND length("wishlists"."person_name") <= 60)),
	CONSTRAINT "wishlists_version_positive" CHECK ("wishlists"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "wishlist_item_images" ADD CONSTRAINT "wishlist_item_images_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_item_images" ADD CONSTRAINT "wishlist_item_images_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_item_images" ADD CONSTRAINT "wishlist_item_images_item_fk" FOREIGN KEY ("family_id","item_id") REFERENCES "public"."wishlist_items"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_list_fk" FOREIGN KEY ("family_id","wishlist_id") REFERENCES "public"."wishlists"("family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_reservations" ADD CONSTRAINT "wishlist_reservations_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_reservations" ADD CONSTRAINT "wishlist_reservations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_reservations" ADD CONSTRAINT "wishlist_reservations_item_fk" FOREIGN KEY ("family_id","item_id") REFERENCES "public"."wishlist_items"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wishlist_items_list_idx" ON "wishlist_items" USING btree ("wishlist_id","status","created_at" DESC NULLS LAST) WHERE "wishlist_items"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wishlists_member_active_unique" ON "wishlists" USING btree ("family_id","owner_user_id") WHERE "wishlists"."owner_user_id" IS NOT NULL AND "wishlists"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wishlists_person_active_unique" ON "wishlists" USING btree ("family_id",lower("person_name")) WHERE "wishlists"."person_name" IS NOT NULL AND "wishlists"."deleted_at" IS NULL;