CREATE TABLE "task_reminder_snoozes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"family_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_reminder_snoozes_task_user_unique" UNIQUE("task_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "notification_outbox" DROP CONSTRAINT "notification_outbox_event_type_valid";--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "digest_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "digest_time" time DEFAULT '08:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "quiet_hours_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "quiet_start" time DEFAULT '23:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "quiet_end" time DEFAULT '08:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "shopping_alerts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "task_reminder_snoozes" ADD CONSTRAINT "task_reminder_snoozes_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_reminder_snoozes" ADD CONSTRAINT "task_reminder_snoozes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_reminder_snoozes" ADD CONSTRAINT "task_reminder_snoozes_task_fk" FOREIGN KEY ("family_id","task_id") REFERENCES "public"."tasks"("family_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_outbox_shopping_pending_unique" ON "notification_outbox" USING btree ("subject_id","recipient_user_id") WHERE "notification_outbox"."event_type" = 'SHOPPING_ADDED' AND "notification_outbox"."status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_quiet_hours_valid" CHECK ("user_settings"."quiet_start" <> "user_settings"."quiet_end");--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_event_type_valid" CHECK ("notification_outbox"."event_type" IN ('TASK_ASSIGNED', 'TASK_DUE_SOON', 'EVENT_REMINDER', 'REMINDER', 'TASK_OVERDUE', 'SHOPPING_ADDED', 'DAILY_DIGEST'));--> statement-breakpoint
-- Phase 12C: birthdays remind the family a week ahead and on the day. Existing
-- birthdays without reminders get both; the worker schedules them
-- (scheduleBirthdayReminders), so next_* stay NULL here.
INSERT INTO "event_reminders" ("family_id", "event_id", "offset_minutes")
SELECT "e"."family_id", "e"."id", "o"."offset_minutes"
FROM "events" "e"
CROSS JOIN (VALUES (0), (10080)) AS "o"("offset_minutes")
WHERE "e"."kind" = 'BIRTHDAY'
  AND "e"."deleted_at" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "event_reminders" "r" WHERE "r"."event_id" = "e"."id");
