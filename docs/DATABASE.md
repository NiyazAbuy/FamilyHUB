# Database Specification — PostgreSQL

All primary keys are UUID unless otherwise stated. Store timestamps as UTC `timestamptz`. Use `numeric` for quantities and money, never floating-point types. Mutable tables should include `created_at` and `updated_at`; important records should use `deleted_at` for soft deletion where appropriate. Add foreign keys, CHECK constraints, unique constraints, and indexes.

## 0. Conventions (implemented in Phase 1)

- PostgreSQL 18. Schema is defined with Drizzle in `src/server/db/schema/`; migrations live in `drizzle/migrations/` and are applied with `npm run db:migrate`.
- Primary keys default to `uuidv7()` (built into PostgreSQL 18): time-ordered UUIDs with better index locality than random UUIDs.
- `updated_at` is maintained by the `set_updated_at()` trigger on every table that has the column; application code does not set it.
- Connections use the `UTC` session time zone.
- Roles: `familyhub_owner` owns the schema and runs migrations; `familyhub_app` is used by the application and receives only `SELECT, INSERT, UPDATE, DELETE` on tables through default privileges. Tables that must be append-only for the application (e.g. `activity_logs`) revoke `UPDATE, DELETE` from `familyhub_app` in their migration.
- Text CHECK constraints use `btrim(value) <> ''` for required names and identifiers.
- Foreign keys use `ON DELETE RESTRICT` unless a child row has no meaning without its parent (sessions and settings cascade with their user).

## 1. Authentication and families

### users
- `id uuid PK`
- `telegram_sub text UNIQUE NOT NULL` — stable OIDC subject
- `telegram_user_id bigint NULL UNIQUE` — only if verified and available
- `username text NULL`
- `first_name text NULL`
- `last_name text NULL`
- `photo_url text NULL`
- `created_at`, `updated_at`
- CHECK: `telegram_sub` is not blank.

### user_sessions
- `id uuid PK`
- `user_id uuid FK users`
- `token_hash text UNIQUE NOT NULL`
- `expires_at timestamptz NOT NULL`
- `revoked_at timestamptz NULL`
- `created_at`
- `user_id` cascades on user deletion; index on `user_id`.
- CHECK: `expires_at > created_at`.

### user_settings
- `user_id uuid PK/FK users`
- `theme text CHECK IN ('LIGHT','DARK','SYSTEM') DEFAULT 'SYSTEM'`
- `locale text NOT NULL DEFAULT 'ru'`
- `timezone text NOT NULL DEFAULT 'Europe/Moscow'`
- `created_at`, `updated_at`

### families
- `id uuid PK`
- `name text NOT NULL`
- `timezone text NOT NULL DEFAULT 'Europe/Moscow'`
- `default_currency char(3) NOT NULL DEFAULT 'RUB'`
.

### family_members
- `id uuid PK`
- `family_id uuid FK families`
- `user_id uuid FK users`
- `joined_at timestamptz NOT NULL`
- `left_at timestamptz NULL`
- Partial unique index for active `(family_id,user_id)` where `left_at IS NULL`.
- Indexes on `(user_id,left_at)` and `(family_id,left_at)`.
- CHECK: `left_at IS NULL OR left_at >= joined_at`.

### family_invitations
- `id uuid PK`
- `family_id uuid FK families`
- `token_hash text UNIQUE NOT NULL`
- `created_by uuid FK users`
- `expires_at timestamptz NOT NULL`
- `accepted_by uuid FK users NULL`
- `accepted_at timestamptz NULL`
- `revoked_at timestamptz NULL`
- `created_at`
- Index `(family_id, created_at DESC)`.
- CHECKs: `expires_at > created_at`; `accepted_by` and `accepted_at` are both null or both set; an invitation cannot be both accepted and revoked.
- Acceptance locks the invitation row (`SELECT ... FOR UPDATE`) so concurrent acceptances cannot both succeed; an existing active member does not consume the invitation.

## 2. Product catalog and shopping (implemented in Phase 4)

Migrations `0002_shopping` and `0003_shopping_updated_at`. Every table below has `family_id`, and each parent exposes `UNIQUE (family_id, id)`, so children use composite foreign keys `(family_id, <parent>_id)`: the database itself rejects a reference to another family's list, product, category, or template. Unit columns accept only the codes `pcs`, `kg`, `g`, `l`, `ml`, `pack` (localized in the UI). Quantities are `numeric(12,3)` and travel through the API as decimal strings.

### product_categories
- `id uuid PK`, `family_id uuid FK families`
- `name text NOT NULL` (1–60 characters)
- `sort_order integer NOT NULL DEFAULT 0`
- `created_at`, `updated_at`, `deleted_at`
- Unique active `(family_id, lower(name))`.
- No starter categories are created; each family adds its own (owner decision, Phase 4).
- Deleting a category (soft) detaches it from products and open items.

### products
- `id uuid PK`, `family_id uuid FK families`
- `name text NOT NULL` (1–200 characters)
- `normalized_name text NOT NULL` — trimmed, lower-cased, whitespace collapsed, «ё» → «е»
- `category_id uuid NULL`, composite FK to `product_categories`
- `default_unit text NULL`
- `created_at`, `updated_at`, `deleted_at`
- Unique active `(family_id, normalized_name)`.

### shopping_lists
- `id uuid PK`, `family_id uuid FK families`
- `title text NOT NULL` (1–100 characters)
- `status text CHECK IN ('ACTIVE','ARCHIVED')`
- `created_by uuid FK users`
- `version integer NOT NULL DEFAULT 1` — optimistic concurrency
- `created_at`, `updated_at`, `deleted_at`
- Index `(family_id, status, updated_at DESC)`.
- Archived lists are read-only: item changes are rejected until the list is restored.

### shopping_items
- `id uuid PK`, `family_id uuid FK families`
- `list_id uuid NOT NULL`, composite FK to `shopping_lists`
- `product_id uuid NULL`, composite FK to `products`
- `category_id uuid NULL`, composite FK to `product_categories` (FR-SHOP-03)
- `name text NOT NULL` (1–200), `note text NULL` (≤1000)
- `quantity numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantity > 0)`, `unit text NULL`
- `status text CHECK IN ('ACTIVE','PURCHASED','CANCELLED')`
- `created_by`, `purchased_by` (FK users), `purchased_at`
- CHECK: `status = 'PURCHASED'` exactly when `purchased_at` and `purchased_by` are set.
- `version integer NOT NULL DEFAULT 1` — optimistic concurrency
- `idempotency_key text NULL`, unique `(family_id, idempotency_key)` — safe retries of item creation and template application
- `created_at`, `updated_at`, `deleted_at`
- Indexes `(list_id, status, created_at)` and `(family_id, created_at DESC)`.

### shopping_templates
- `id uuid PK`, `family_id uuid FK families`
- `name text NOT NULL` (1–100), `created_by uuid FK users`
- `created_at`, `updated_at`, `deleted_at`.

### shopping_template_items
- `id uuid PK`, `family_id uuid FK families`
- `template_id uuid NOT NULL`, composite FK to `shopping_templates` (cascade)
- `product_id`, `category_id` — composite FKs, nullable
- `name text NOT NULL`, `quantity numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantity > 0)`, `unit text NULL`
- `sort_order integer NOT NULL DEFAULT 0`.

### purchase_records
- `id uuid PK`, `family_id uuid FK families`
- `shopping_item_id uuid NULL`, composite FK to `shopping_items`
- `name text NOT NULL` — snapshot, so history survives later edits
- `purchased_by uuid FK users`, `purchased_at timestamptz NOT NULL`
- `quantity numeric(12,3) NULL`, `unit text NULL`
- `total_price numeric(14,2) NULL`, `currency char(3) NULL` — optional informational metadata only (not used by the UI yet)
- `idempotency_key text NOT NULL`, unique `(family_id, idempotency_key)`
- `cancelled_at`, `cancelled_by` — set when a purchase is undone ("Вернуть в список"); cancelled records are hidden from history
- Unique `(shopping_item_id) WHERE cancelled_at IS NULL` — at most one effective purchase per item.
- Index `(family_id, purchased_at DESC)`.
- Creating a purchase record never creates an `expenses` record.

## 3. Household inventory (implemented in Phase 5)

Migrations `0004_inventory` and `0005_inventory_ledger`. Same conventions as shopping: `family_id` on every table and composite same-family foreign keys. `products.stock_unit` (added in `0004`) is the single unit of all lots of a product, fixed by the first stock-in (no unit conversion). Inventory is tracked only for catalog products; adding a free-text purchase creates its product.

### inventory_lots
- `id uuid PK`, `family_id uuid FK families`
- `product_id uuid NOT NULL`, composite FK to `products`
- `quantity_remaining numeric(12,3) NOT NULL CHECK (quantity_remaining >= 0)`
- `unit text NOT NULL` (unit code)
- `received_at timestamptz NOT NULL DEFAULT now()`
- `expires_on date NULL` — a calendar day; "expiring soon" (7 days) is computed in the family's time zone
- `note text NULL` (≤1000), `created_by uuid FK users`, `version integer` (optimistic concurrency for date/note edits)
- `created_at`, `updated_at`, `deleted_at`
- Indexes `(family_id, product_id, expires_on)` and `(family_id, product_id, received_at)`.
- The balance changes only through operations and movements.

### inventory_operations
- `id uuid PK`, `family_id uuid FK families`, `product_id` (composite FK)
- `type text CHECK IN ('STOCK_IN','CONSUME','ADJUST','WRITE_OFF')`
- `quantity numeric(12,3) NOT NULL CHECK (quantity >= 0)` — requested amount, or the counted amount for a recount
- `idempotency_key text NOT NULL`, unique `(family_id, idempotency_key)` — the operation owns the key, so one FIFO consumption can create several movements (resolves the Phase 1 open issue)
- `purchase_record_id uuid NULL`, composite FK to `purchase_records`; unique when set — a purchase is added to inventory once
- `created_by`, `created_at`.

### inventory_movements
- `id uuid PK`, `family_id uuid FK families`
- `operation_id`, `lot_id` — composite FKs
- `type text CHECK IN ('IN','OUT','ADJUSTMENT','EXPIRED')`
- `quantity_delta numeric(12,3)`: IN positive; OUT and EXPIRED negative; ADJUSTMENT non-zero
- `created_by`, `created_at`
- Invariant (tested): for every lot, `sum(quantity_delta) = quantity_remaining`.

Operations and movements are append-only for the application: `0005` revokes `UPDATE`, `DELETE`, `TRUNCATE` from `familyhub_app`.

### inventory_settings
- `id uuid PK`, `family_id uuid FK families`, `product_id` (composite FK)
- `minimum_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (minimum_quantity >= 0)` — "Мало" when the balance is at or below a positive minimum
- `created_at`, `updated_at`; unique `(family_id, product_id)`.
- `auto_add_to_shopping` from the original draft is not implemented: the app only offers adding to shopping (owner decision, Phase 5).

## 4. Tasks (implemented in Phase 6)

Migrations `0006_tasks` and `0007_tasks_updated_at`. Every task table has `family_id` and composite same-family foreign keys, as in shopping and inventory.

### tasks
- `id uuid PK`, `family_id uuid NOT NULL FK families`
- `visibility text CHECK IN ('FAMILY','PRIVATE')` — a private task also belongs to a family and is visible only to its creator (owner decision А, Phase 6)
- `title text NOT NULL` (≤200), `description text NULL` (≤5000)
- `creator_id uuid FK users`
- `status text CHECK IN ('NEW','IN_PROGRESS','COMPLETED','CANCELLED')`; `completed_at` is set exactly when the status is `COMPLETED` (CHECK)
- `priority text CHECK IN ('LOW','MEDIUM','HIGH','URGENT')`
- `due_date date NULL`, `due_time time NULL` — wall-clock date and optional time in the family's time zone; a time requires a date (CHECK). A task without a time is overdue after its day ends.
- `recurrence_id uuid NULL` (composite FK to `task_recurrences`), `occurrence_date date NULL` — set together (CHECK); unique `(recurrence_id, occurrence_date)`
- `idempotency_key text NULL`, unique `(family_id, idempotency_key)` — optional retry-safe create
- `version integer` (optimistic concurrency), `created_at`, `updated_at`, `deleted_at`
- Index `(family_id, status, due_date)`.

### task_recurrences
- `id uuid PK`, `family_id uuid FK families`
- `rrule text NOT NULL` — RFC 5545 subset: `FREQ` (DAILY, WEEKLY, MONTHLY, YEARLY), `INTERVAL` (1–99), `BYDAY` for weekly rules. Monthly/yearly dates missing in a short month fall on its last day.
- `starts_on date NOT NULL` — the first occurrence (DTSTART)
- `active boolean NOT NULL DEFAULT true`, `created_by`, timestamps.

Recurring instances are ordinary tasks that reference the series. When an instance is completed or cancelled, the next one is created in the same transaction: the first occurrence after the instance's occurrence and due dates, and not before today. Each instance gets at most one successor (series row lock plus the unique `(recurrence_id, occurrence_date)`), so retries, concurrent closing, or reopening and closing again never create duplicates. The successor copies title, description, priority, visibility, due time, assignees who are still members, and the checklist (unticked). Removing the rule or deleting an instance deactivates the series. This replaces the original `task_recurrences.task_id` draft; calendar events keep `recurrence_rules` (Phase 7).

### task_assignees
- `id uuid PK`, `family_id`, `task_id` (composite FK), `user_id FK users`, `assigned_by FK users`, `created_at`
- Unique `(task_id, user_id)`; index `(family_id, user_id)`. New assignees must be active members; a private task can only be assigned to its creator.

### task_checklist_items
- `id uuid PK`, `family_id`, `task_id` (composite FK), `title text` (≤200), `is_completed boolean`, `sort_order integer`, timestamps. At most 100 items per task (service rule).

### task_comments
- `id uuid PK`, `family_id`, `task_id` (composite FK), `user_id FK users`, `body text` (≤4000), timestamps, `deleted_at`. Only the author edits or deletes a comment.

## 5. Calendar and reminders (implemented in Phase 7)

Migrations `0008_calendar` and `0009_calendar_updated_at`. Same conventions as tasks: `family_id` on every table, composite same-family foreign keys, private records visible to their creator only.

### events
- `id uuid PK`, `family_id uuid NOT NULL FK families`
- `visibility text CHECK IN ('FAMILY','PRIVATE')`, `kind text CHECK IN ('EVENT','BIRTHDAY')`
- `title text NOT NULL` (≤200), `description text NULL` (≤5000)
- `all_day boolean`; timed events use `start_at`/`end_at timestamptz` (UTC), all-day events use `start_date`/`end_date date` (end inclusive), never both (CHECK). All-day dates therefore never shift with time zones.
- `timezone text NOT NULL` — the family time zone at save time; recurring timed events keep their wall-clock time in it (09:00 stays 09:00 across DST)
- `rrule text NULL` — RFC 5545 subset (`FREQ`, `INTERVAL`, `BYDAY`, `UNTIL`); NULL for a single event. Birthdays are all-day and `FREQ=YEARLY`.
- `birth_year integer NULL` — birthdays: shows the age
- `created_by`, `version` (optimistic concurrency), timestamps, `deleted_at`.

Occurrences are expanded on read for the requested range (at most 62 days) and never stored (FR-CAL-06). The generic `recurrence_rules` draft table is not used: events keep their rule in `rrule`, tasks use `task_recurrences` (§4).

### event_participants
- `id`, `family_id`, `event_id` (composite FK), `user_id`, `created_at`; unique `(event_id, user_id)`. Participants must be active members; a private event has none.

### event_exceptions
- `id`, `family_id`, `event_id` (composite FK), `occurrence_date date` (the original date), unique `(event_id, occurrence_date)`
- `cancelled boolean`, override columns `title`, `description`, `start_at`/`end_at`, `start_date`/`end_date`.

Recurring edits and deletions name a scope: `THIS_OCCURRENCE` writes an exception; `THIS_AND_FUTURE` ends the series with `UNTIL` the day before and creates a new event from the edited occurrence (exceptions on or after it are dropped); `ALL` changes the series, moving its start by as many days as the edited occurrence moved, and drops exceptions when the schedule changes.

### event_reminders
- `id`, `family_id`, `event_id` (composite FK), `offset_minutes` (0, 10, 60, 1440, 10080; for all-day events 0, 1440, 10080 days before at 09:00), unique `(event_id, offset_minutes)`
- `next_occurrence_date`, `next_fire_at` — the next reminder of this offset; recomputed when the event changes and advanced by the worker. Index on `next_fire_at`.

### reminders
- Standalone personal reminders: `id`, `family_id`, `user_id` (author and only recipient), `title` (≤200), `remind_at timestamptz`, `status CHECK IN ('ACTIVE','SENT','CANCELLED')`, `version`, timestamps.

The original draft `reminders` table with `event_id`/`task_id` is replaced by `event_reminders` and the escalating task reminders (§4, `notification_outbox`).

## 6. Finance

### expense_categories
- `id uuid PK`
- `family_id uuid FK families`
- `name text NOT NULL`
- `icon text NULL`
- timestamps and `deleted_at`
- Unique active `(family_id,lower(name))`.

### expenses
- `id uuid PK`
- `family_id uuid FK families`
- `amount numeric(14,2) NOT NULL CHECK (amount > 0)`
- `currency char(3) NOT NULL`
- `category_id uuid FK expense_categories NULL`
- `paid_by uuid FK users`
- `expense_date date NOT NULL`
- `comment text NULL`
- `purchase_record_id uuid FK purchase_records NULL` — optional reference only
- `created_by uuid FK users`
- timestamps and `deleted_at`
- Indexes `(family_id,expense_date DESC)` and `(family_id,category_id,expense_date)`.

### budgets
- `id uuid PK`
- `family_id uuid FK families`
- `category_id uuid FK expense_categories NULL` — null means overall family budget
- `amount numeric(14,2) NOT NULL CHECK (amount > 0)`
- `currency char(3) NOT NULL`
- `period_start date NOT NULL`
- `period_end date NOT NULL`
- timestamps
- CHECK `period_end >= period_start`.

## 7. Notes, activity, and integrations

### notes
- `id uuid PK`
- `family_id uuid FK families NULL`
- `owner_id uuid FK users`
- `visibility text CHECK IN ('PRIVATE','FAMILY')`
- `title text NOT NULL`
- `content text NOT NULL DEFAULT ''`
- `is_pinned boolean NOT NULL DEFAULT false`
- timestamps and `deleted_at`
- PRIVATE notes are accessible only to owner_id; FAMILY notes require family_id.

### note_tags
- `id uuid PK`
- `note_id uuid FK notes`
- `tag text NOT NULL`
- Unique `(note_id,lower(tag))`.

### activity_logs
- `id uuid PK`
- `family_id uuid FK families NULL`
- `user_id uuid FK users NULL`
- `action text NOT NULL`
- `entity_type text NOT NULL`
- `entity_id uuid NULL`
- `metadata jsonb NOT NULL DEFAULT '{}'`
- `created_at`
- Indexes `(family_id,created_at DESC)` and `(entity_type,entity_id)`.
- Never store private note contents or secrets. Ordinary users cannot UPDATE/DELETE.

### notifications (created in Phase 7)
- In-app inbox: `id`, `user_id`, `family_id`, `outbox_id uuid UNIQUE FK notification_outbox` (a reprocessed event never creates a second row), `type` (outbox event type), `title` (snapshot of the subject's title), `occurs_at`, `link` (relative path, CHECK), `read_at`, `created_at`.
- Indexes `(user_id, created_at DESC)` and partial `(user_id) WHERE read_at IS NULL`.

### notification_preferences
- `id uuid PK`
- `user_id uuid FK users`
- `channel text CHECK IN ('IN_APP','WEB_PUSH','TELEGRAM')`
- `enabled boolean NOT NULL DEFAULT true`
- timestamps
- Unique `(user_id,channel)`.

### notification_outbox (created in Phase 6)
- `id uuid PK`
- `family_id uuid FK families NULL`
- `recipient_user_id uuid FK users`
- `event_type text CHECK IN ('TASK_ASSIGNED','TASK_DUE_SOON','EVENT_REMINDER','REMINDER')` (extended by later phases)
- `subject_type text NOT NULL`, `subject_id uuid NOT NULL` — the record the event is about; index `(subject_type, subject_id, status)` lets pending events be cancelled
- `payload jsonb NOT NULL` — identifiers only (e.g. `{ "taskId" }`); the worker reloads the record at delivery time, so private content is never copied
- No `channel` column: one event per recipient; the worker (Phase 8) fans it out to the recipient's enabled channels and records each attempt in `notification_deliveries`.
- `idempotency_key text UNIQUE NOT NULL`
- `status text CHECK IN ('PENDING','PROCESSING','SENT','RETRY','FAILED','CANCELLED')`
- `attempts integer NOT NULL DEFAULT 0`
- `next_attempt_at timestamptz NOT NULL DEFAULT now()`
- `locked_at timestamptz NULL`
- `sent_at timestamptz NULL`
- `last_error_code text NULL`
- timestamps
- Index `(status,next_attempt_at)`.
- Phase 6 events: `TASK_ASSIGNED` (key `task_assigned:<assignee row id>`, due now; not sent to the person who assigned themself) and `TASK_DUE_SOON` (key `task_due:<task>:<user>:<instant>`; recipients are the assignees, or the creator when nobody is assigned). Since Phase 7 due-date reminders escalate (owner request): an all-day task is reminded on its due day at 09:00, 15:00, 19:00, 21:00, 22:00, 23:00 and 23:30; a timed task at 09:00 on the due day (when earlier than three hours before), then 3 h, 1 h, 30 min and 10 min before (`src/lib/tasks.ts`, `dueReminderTimes`). `tasks.remind` (default true) turns them off. Phase 7 adds `EVENT_REMINDER` (key `event_reminder:<reminder>:<user>:<instant>`, enqueued by the worker) and `REMINDER` (standalone reminders). Changing the due date, assignees or status cancels stale pending reminders; re-enqueueing a cancelled key re-activates it.

### notification_deliveries
- `id uuid PK`
- `outbox_id uuid FK notification_outbox`
- `recipient_user_id uuid FK users`
- `channel text NOT NULL`
- `status text NOT NULL`
- `provider_message_id text NULL`
- `sent_at timestamptz NULL`
- `error_code text NULL`
- `created_at`.

### push_subscriptions
- `id uuid PK`
- `user_id uuid FK users`
- `endpoint text UNIQUE NOT NULL`
- `p256dh text NOT NULL`
- `auth_secret text NOT NULL`
- `active boolean NOT NULL DEFAULT true`
- timestamps.

### telegram_connections
- `id uuid PK`
- `user_id uuid FK users UNIQUE`
- `telegram_user_id bigint UNIQUE NOT NULL`
- `chat_id bigint NOT NULL`
- `bot_started_at timestamptz NOT NULL`
- timestamps.

### voice_requests
- `id uuid PK`
- `user_id uuid FK users`
- `family_id uuid FK families`
- `audio_storage_path text NULL`
- `transcript text NULL`
- `parsed_items jsonb NULL`
- `status text CHECK IN ('UPLOADED','TRANSCRIBED','PARSED','CONFIRMED','FAILED','EXPIRED')`
- `expires_at timestamptz NOT NULL`
- timestamps.

## 8. Critical transaction and integrity rules

- Verify that products, lists, lots, tasks, and events belong to the same family as the operation.
- Enforce same-family relationships through service checks and composite foreign keys where practical.
- Purchase: update the shopping item and create its purchase record in one transaction. Repeating the same idempotency key returns the original result.
- Stock-in: create lot and IN movement in one transaction.
- Stock-out: allocate quantity across FIFO lots and create OUT movements in one transaction.
- Adjustments: movement and lot balance update in one transaction.
- Never allow negative balances.
- Use row locks or optimistic concurrency for simultaneous stock changes.
- Create required activity/outbox records in the same transaction as the business operation.
