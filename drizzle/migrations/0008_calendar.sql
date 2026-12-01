CREATE TABLE "event_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"occurrence_date" date NOT NULL,
	"cancelled" boolean DEFAULT false NOT NULL,
	"title" text,
	"description" text,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"start_date" date,
	"end_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_exceptions_event_occurrence_unique" UNIQUE("event_id","occurrence_date"),
	CONSTRAINT "event_exceptions_title_valid" CHECK ("event_exceptions"."title" IS NULL OR (btrim("event_exceptions"."title") <> '' AND length("event_exceptions"."title") <= 200)),
	CONSTRAINT "event_exceptions_description_length" CHECK ("event_exceptions"."description" IS NULL OR length("event_exceptions"."description") <= 5000),
	CONSTRAINT "event_exceptions_time_pair" CHECK (("event_exceptions"."start_at" IS NULL) = ("event_exceptions"."end_at" IS NULL) AND ("event_exceptions"."start_date" IS NULL) = ("event_exceptions"."end_date" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "event_participants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_participants_event_user_unique" UNIQUE("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "event_reminders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"offset_minutes" integer NOT NULL,
	"next_occurrence_date" date,
	"next_fire_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_reminders_event_offset_unique" UNIQUE("event_id","offset_minutes"),
	CONSTRAINT "event_reminders_offset_range" CHECK ("event_reminders"."offset_minutes" BETWEEN 0 AND 10080),
	CONSTRAINT "event_reminders_next_pair" CHECK (("event_reminders"."next_occurrence_date" IS NULL) = ("event_reminders"."next_fire_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"visibility" text DEFAULT 'FAMILY' NOT NULL,
	"kind" text DEFAULT 'EVENT' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"all_day" boolean DEFAULT false NOT NULL,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"start_date" date,
	"end_date" date,
	"timezone" text NOT NULL,
	"rrule" text,
	"birth_year" integer,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "events_family_id_id_unique" UNIQUE("family_id","id"),
	CONSTRAINT "events_visibility_valid" CHECK ("events"."visibility" IN ('FAMILY', 'PRIVATE')),
	CONSTRAINT "events_kind_valid" CHECK ("events"."kind" IN ('EVENT', 'BIRTHDAY')),
	CONSTRAINT "events_title_valid" CHECK (btrim("events"."title") <> '' AND length("events"."title") <= 200),
	CONSTRAINT "events_description_length" CHECK ("events"."description" IS NULL OR length("events"."description") <= 5000),
	CONSTRAINT "events_timing_valid" CHECK (("events"."all_day" AND "events"."start_date" IS NOT NULL AND "events"."end_date" IS NOT NULL
            AND "events"."start_at" IS NULL AND "events"."end_at" IS NULL AND "events"."end_date" >= "events"."start_date")
        OR (NOT "events"."all_day" AND "events"."start_at" IS NOT NULL AND "events"."end_at" IS NOT NULL
            AND "events"."start_date" IS NULL AND "events"."end_date" IS NULL AND "events"."end_at" >= "events"."start_at")),
	CONSTRAINT "events_rrule_format" CHECK ("events"."rrule" IS NULL OR "events"."rrule" ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)'),
	CONSTRAINT "events_birthday_all_day" CHECK ("events"."kind" <> 'BIRTHDAY' OR "events"."all_day"),
	CONSTRAINT "events_birth_year_range" CHECK ("events"."birth_year" IS NULL OR ("events"."birth_year" BETWEEN 1900 AND 2200)),
	CONSTRAINT "events_version_positive" CHECK ("events"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"family_id" uuid,
	"outbox_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"occurs_at" timestamp with time zone,
	"link" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_outbox_id_unique" UNIQUE("outbox_id"),
	CONSTRAINT "notifications_link_relative" CHECK ("notifications"."link" IS NULL OR "notifications"."link" LIKE '/%')
);
--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"remind_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_title_valid" CHECK (btrim("reminders"."title") <> '' AND length("reminders"."title") <= 200),
	CONSTRAINT "reminders_status_valid" CHECK ("reminders"."status" IN ('ACTIVE', 'SENT', 'CANCELLED')),
	CONSTRAINT "reminders_version_positive" CHECK ("reminders"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "notification_outbox" DROP CONSTRAINT "notification_outbox_event_type_valid";--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "remind" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "event_exceptions" ADD CONSTRAINT "event_exceptions_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_exceptions" ADD CONSTRAINT "event_exceptions_event_fk" FOREIGN KEY ("family_id","event_id") REFERENCES "public"."events"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_event_fk" FOREIGN KEY ("family_id","event_id") REFERENCES "public"."events"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_reminders" ADD CONSTRAINT "event_reminders_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_reminders" ADD CONSTRAINT "event_reminders_event_fk" FOREIGN KEY ("family_id","event_id") REFERENCES "public"."events"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_outbox_id_notification_outbox_id_fk" FOREIGN KEY ("outbox_id") REFERENCES "public"."notification_outbox"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_participants_family_user_idx" ON "event_participants" USING btree ("family_id","user_id");--> statement-breakpoint
CREATE INDEX "event_reminders_next_fire_idx" ON "event_reminders" USING btree ("next_fire_at");--> statement-breakpoint
CREATE INDEX "events_family_start_at_idx" ON "events" USING btree ("family_id","start_at");--> statement-breakpoint
CREATE INDEX "events_family_start_date_idx" ON "events" USING btree ("family_id","start_date");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notifications_user_unread_idx" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" IS NULL;--> statement-breakpoint
CREATE INDEX "reminders_family_user_remind_idx" ON "reminders" USING btree ("family_id","user_id","remind_at");--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_event_type_valid" CHECK ("notification_outbox"."event_type" IN ('TASK_ASSIGNED', 'TASK_DUE_SOON', 'EVENT_REMINDER', 'REMINDER'));