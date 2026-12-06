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
- Notification settings (Phase 12C, migration `0015`): `digest_enabled boolean DEFAULT true`, `digest_time time DEFAULT '08:00'`, `quiet_hours_enabled boolean DEFAULT true`, `quiet_start time DEFAULT '23:00'`, `quiet_end time DEFAULT '08:00'` (CHECK start ≠ end; may cross midnight), `shopping_alerts boolean DEFAULT true`. Times are wall-clock times in the family's time zone.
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

### product_barcodes (implemented 2026-12, migrations `0018_product_barcodes`, `0019_product_barcodes_updated_at`)
- `id`, `family_id`, `product_id` (composite FK to `products`, `ON DELETE CASCADE`), `code` (`CHECK code ~ '^[0-9]{6,14}$'`: EAN-8, EAN-13, UPC-A/E, ITF-14), `created_by`, `created_at`, `updated_at`.
- Unique `(family_id, code)`: a code belongs to one product per family; one product may have several codes (different brands of «Молоко»). Saving a code with another product moves it (`INSERT … ON CONFLICT DO UPDATE`).
- Written by stock-in when the user scanned a code; read by the barcode lookup.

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
- `total_price numeric(14,2) NULL`, `currency char(3) NULL` — the price paid for this line, entered in the basket (2026-12); the last priced purchase of a name is the price memory for estimates and suggestions
- `expense_id uuid NULL` — composite FK to `expenses`; set by «Записать покупку» (migration `0020_purchase_expense`). A recorded purchase's price can no longer be changed.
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

### task_reminder_snoozes (Phase 12C)
- `id`, `family_id`, `task_id` (composite FK, cascade), `user_id FK users`, `until timestamptz`, timestamps; unique `(task_id, user_id)`.
- «Отложить» on a task reminder: the user gets no reminder about the task scheduled before `until`.

### Task reminders (`tasks.remind`, Phases 7 and 12C)
`remind` («Напоминать, пока не отмечу», on by default) schedules `TASK_DUE_SOON` outbox events for the due day (`dueReminderTimes` in `src/lib/tasks.ts`): 09:00, 13:00, then more and more often until 22:45 for an all-day task; for a timed task also 3 h, 1 h, 30 min, 10 min before and at the due time. While the task stays open after its due day, the worker adds `TASK_OVERDUE` events every day at 09:00, 13:00, 17:00, 20:00, 22:00 (idempotency key per task, recipient and slot). A reminder more than 30 minutes late is dropped instead of sent.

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

## 6. Finance (implemented in Phase 9)

Migrations `0012_finance_notes_activity` and `0013_activity_append_only`.

### expense_categories
- `id`, `family_id`, `name` (≤60), `sort_order`, timestamps, `deleted_at`; unique active `(family_id, lower(name))`; `UNIQUE (family_id, id)` for composite foreign keys.
- Deleting a category is soft: old expenses keep its name; its budget is removed. Suggested defaults (Продукты, Дом, Транспорт, Здоровье, Дети, Развлечения, Одежда, Прочее) are added only on request.

### expenses
- `id`, `family_id`, `amount numeric(14,2) CHECK (amount > 0)`, `currency char(3)` (the family currency at creation; no conversion), `category_id` (composite FK, nullable), `paid_by FK users` (an active member when set), `expense_date date`, `comment` (≤1000), `created_by`, `idempotency_key` (optional, unique per family), `version`, timestamps, `deleted_at`.
- Indexes `(family_id, expense_date DESC)` and `(family_id, category_id, expense_date)`.
- Expenses are created only by an explicit request; purchases never create them. The draft `purchase_record_id` reference is not implemented.

### budgets
- Monthly limits (owner decision Б): `id`, `family_id`, `category_id` (NULL = the whole family), `amount numeric(14,2) > 0`, `currency`, timestamps; `UNIQUE NULLS NOT DISTINCT (family_id, category_id)` — one overall budget and one per category, applied to every month, so budgets cannot overlap. Replaces the draft `period_start`/`period_end`.

Totals are computed with SQL `sum()` on `NUMERIC` and combined in the application with exact integer kopecks (`src/lib/finance.ts`). Expenses in a currency other than the family currency (after a currency change) are reported separately.

## 7. Notes, activity, and integrations

### notes (implemented in Phase 9)
- `id`, `family_id NOT NULL`, `owner_id`, `visibility CHECK IN ('FAMILY','PRIVATE')`, `title` (≤200), `content` (≤20 000), `is_pinned`, `version`, timestamps, `deleted_at`.
- A private note belongs to a family but only its owner sees it (same rule as tasks and events). Any member edits a family note; only the owner changes visibility.

### note_tags
- `id`, `family_id`, `note_id` (composite FK), `tag` (≤40); unique `(note_id, lower(tag))`. Tags replace the separate note category of FR-NOTE-02 (owner decision Д). Search uses `ILIKE` on title, content and tags.

### activity_logs (implemented in Phase 9)
- `id`, `family_id NOT NULL`, `user_id` (nullable, `ON DELETE SET NULL`), `action` (e.g. `task.completed`, see `src/lib/activity.ts`), `entity_type`, `entity_id`, `metadata jsonb` (titles, amounts, quantities), `created_at`; indexes `(family_id, created_at DESC)` and `(entity_type, entity_id)`.
- Written in the same transaction as the action. Private tasks, events and notes are never recorded; note contents never are.
- Append-only: migration `0013` revokes `UPDATE`, `DELETE`, `TRUNCATE` from `familyhub_app`.

### notification_outbox event types
`TASK_ASSIGNED`, `TASK_DUE_SOON`, `EVENT_REMINDER`, `REMINDER`, and since Phase 12C (migration `0015`) `TASK_OVERDUE`, `SHOPPING_ADDED` (subject: the shopping list; payload `since`, and `until` once held by quiet hours) and `DAILY_DIGEST` (subject: the family; no in-app copy). A partial unique index `(subject_id, recipient_user_id) WHERE event_type = 'SHOPPING_ADDED' AND status = 'PENDING'` keeps one collecting message per list and recipient.

Migration `0015` also gives every existing birthday without reminders two of them (a week before and on the day); the worker computes their first time.

### notifications (created in Phase 7)
- In-app inbox: `id`, `user_id`, `family_id`, `outbox_id uuid UNIQUE FK notification_outbox` (a reprocessed event never creates a second row), `type` (outbox event type), `title` (snapshot of the subject's title), `occurs_at`, `link` (relative path, CHECK), `read_at`, `created_at`.
- Indexes `(user_id, created_at DESC)` and partial `(user_id) WHERE read_at IS NULL`.

### Notification channels (implemented in Phase 8)

Migrations `0010_channels` and `0011_channels_updated_at`.

#### notification_preferences
- `id`, `user_id`, `channel CHECK IN ('TELEGRAM','WEB_PUSH')`, `enabled`, timestamps; unique `(user_id, channel)`.
- No row means enabled. In-app notifications are always on, so `IN_APP` from the draft is not stored.

#### notification_deliveries
- `id`, `outbox_id FK notification_outbox`, `recipient_user_id`, `channel`, `target` (chat ID or push subscription ID), `status CHECK IN ('SENT','FAILED')`, `attempts`, `error_code` (e.g. `TELEGRAM_403`, `PUSH_410`), `provider_message_id`, `sent_at`, timestamps.
- Unique `(outbox_id, channel, target)`: a target already `SENT` is skipped when the event is retried. Failed deliveries are the observable record of channel problems (also shown to the user in settings).

#### push_subscriptions
- `id`, `user_id`, `endpoint text UNIQUE` (https only), `p256dh`, `auth_secret`, `user_agent`, `active`, `last_error_code`, timestamps.
- Deactivated when the push service answers 404/410; re-subscribing reactivates and reassigns the endpoint.

#### telegram_connections
- `id`, `user_id UNIQUE`, `telegram_user_id bigint UNIQUE`, `chat_id bigint`, `active_family_id` (family for bot commands, re-verified on use), `pending_add_text` (list choice of the earlier `/add` flow; plain-text entries no longer use it — the bot's answer keeps the added items in its buttons), `bot_started_at`, `blocked_at` (set when Telegram reports the bot was blocked; nothing is sent then), timestamps.
- Created only through a one-time link token (below), never from client-supplied IDs.

#### telegram_link_tokens
- `id`, `user_id`, `token_hash UNIQUE` (SHA-256; the raw token exists only in the `t.me/<bot>?start=` link), `expires_at` (10 minutes), `used_at`, `created_at`.

#### telegram_updates
- `update_id bigint PK`, `received_at`. Every processed update ID; a redelivered update is ignored (released again if handling fails, so Telegram's retry is processed).

### service_heartbeats (implemented in Phase 11)
- Migration `0014_service_heartbeats`. `name text PK` (`worker`, `backup`), `beat_at timestamptz`. The worker updates its row every tick; the backup service after every successful backup. Read by `/api/v1/health`.

### voice_requests (planned, Phase 10 postponed)
- `id uuid PK`
- `user_id uuid FK users`
- `family_id uuid FK families`
- `audio_storage_path text NULL`
- `transcript text NULL`
- `parsed_items jsonb NULL`
- `status text CHECK IN ('UPLOADED','TRANSCRIBED','PARSED','CONFIRMED','FAILED','EXPIRED')`
- `expires_at timestamptz NOT NULL`
- timestamps.

## 7.1 Wishlists (implemented 2026-12, migrations `0016_wishlists`, `0017_wishlists_updated_at`)

Design: `docs/superpowers/specs/2026-12-06-wishlists-design.md`.

### wishlists
- `id`, `family_id`, `owner_user_id` (FK `users`, a member's own list) **or** `person_name` (1–60, a list kept for someone without an account, such as a child) — `CHECK` exactly one; `created_by`, `version`, timestamps, `deleted_at`; `UNIQUE (family_id, id)`.
- Unique active member list `(family_id, owner_user_id)` and unique active person list `(family_id, lower(person_name))` (partial indexes on `deleted_at IS NULL`).
- A member's list is created on first use (`openMemberWishlist`, `INSERT … ON CONFLICT DO NOTHING`). Membership is verified by the service: `family_members` has only a partial unique index, so there is no composite FK to it.

### wishlist_items
- `id`, `family_id`, `wishlist_id` (composite FK), `title` (1–200), `price numeric(12,2) NULL CHECK (price >= 0)`, `currency char(3)` (the family currency when the price is set; `CHECK` both or neither), `url` (≤2000, `^https?://`), `comment` (≤1000), `status CHECK IN ('ACTIVE','RECEIVED')`, `received_at`, `created_by`, `version`, timestamps, `deleted_at`.
- Index `(wishlist_id, status, created_at DESC)` where `deleted_at IS NULL`.

### wishlist_item_images
- `item_id` PK (composite FK to the item, `ON DELETE CASCADE`), `family_id`, `image_id` (new on every replacement, part of the image URL), `full bytea` (WebP ≤1280 px), `thumb bytea` (WebP ≤480 px), `width`, `height`, `full_bytes`, `thumb_bytes`, `created_by`, `created_at`.
- Separate from the items so list queries never read image bytes. Deleting a wish (soft) deletes its image row in the same transaction.

### wishlist_reservations («Я подарю»)
- `item_id` PK (composite FK, `ON DELETE CASCADE`), `family_id`, `user_id`, `created_at`.
- Never returned to the owner of a member's list and never written to `activity_logs`. A reservation by a member who left the family is ignored and replaced on the next reservation.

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
