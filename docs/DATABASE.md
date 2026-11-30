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
- `created_by uuid FK users`
- `created_at`, `updated_at`, `deleted_at`
- CHECK: `name` is not blank; `default_currency` matches `^[A-Z]{3}# Database Specification — PostgreSQL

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

## 2. Product catalog and shopping

### product_categories
- `id uuid PK`
- `family_id uuid FK families`
- `name text NOT NULL`
- `icon text NULL`
- `sort_order integer NOT NULL DEFAULT 0`
- timestamps and `deleted_at`
- Unique active `(family_id, lower(name))`.

### products
- `id uuid PK`
- `family_id uuid FK families`
- `name text NOT NULL`
- `normalized_name text NOT NULL`
- `category_id uuid FK product_categories NULL`
- `default_unit text NULL`
- timestamps and `deleted_at`
- Index `(family_id, normalized_name)`.

### shopping_lists
- `id uuid PK`
- `family_id uuid FK families`
- `title text NOT NULL`
- `status text CHECK IN ('ACTIVE','ARCHIVED')`
- `created_by uuid FK users`
- timestamps and `deleted_at`
- Index `(family_id,status,updated_at DESC)`.

### shopping_items
- `id uuid PK`
- `family_id uuid FK families`
- `list_id uuid FK shopping_lists`
- `product_id uuid FK products NULL`
- `name text NOT NULL`
- `quantity numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantity > 0)`
- `unit text NULL`
- `note text NULL`
- `status text CHECK IN ('ACTIVE','PURCHASED','CANCELLED')`
- `created_by uuid FK users`
- `purchased_by uuid FK users NULL`
- `purchased_at timestamptz NULL`
- `version integer NOT NULL DEFAULT 1`
- timestamps and `deleted_at`
- Indexes `(list_id,status,created_at)` and `(family_id,created_at DESC)`.

### shopping_templates
- `id uuid PK`
- `family_id uuid FK families`
- `name text NOT NULL`
- `created_by uuid FK users`
- timestamps and `deleted_at`.

### shopping_template_items
- `id uuid PK`
- `template_id uuid FK shopping_templates`
- `product_id uuid FK products NULL`
- `name text NOT NULL`
- `quantity numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantity > 0)`
- `unit text NULL`
- `sort_order integer NOT NULL DEFAULT 0`.

### purchase_records
- `id uuid PK`
- `family_id uuid FK families`
- `shopping_item_id uuid FK shopping_items NULL`
- `purchased_by uuid FK users`
- `purchased_at timestamptz NOT NULL`
- `quantity numeric(12,3) NULL`
- `unit text NULL`
- `total_price numeric(14,2) NULL` — optional informational purchase metadata only
- `currency char(3) NULL`
- `idempotency_key text NOT NULL`
- Unique `(family_id,idempotency_key)`.
- Creating a purchase record must never automatically create an `expenses` record.

## 3. Household inventory

### inventory_lots
- `id uuid PK`
- `family_id uuid FK families`
- `product_id uuid FK products`
- `quantity_remaining numeric(12,3) NOT NULL CHECK (quantity_remaining >= 0)`
- `unit text NULL`
- `received_at timestamptz NOT NULL`
- `expires_at timestamptz NULL`
- `note text NULL`
- `created_by uuid FK users`
- `version integer NOT NULL DEFAULT 1`
- timestamps and `deleted_at`
- Indexes `(family_id,product_id,expires_at)` and `(family_id,received_at)`.

### inventory_movements
- `id uuid PK`
- `family_id uuid FK families`
- `lot_id uuid FK inventory_lots`
- `type text CHECK IN ('IN','OUT','ADJUSTMENT','EXPIRED')`
- `quantity_delta numeric(12,3) NOT NULL CHECK (quantity_delta <> 0)`
- `reason text NULL`
- `source_type text NULL`
- `source_id uuid NULL`
- `idempotency_key text NOT NULL`
- `created_by uuid FK users`
- `created_at`
- Unique `(family_id,idempotency_key)`.
- IN must be positive; OUT and EXPIRED must be negative; ADJUSTMENT may be positive or negative.

### inventory_settings
- `id uuid PK`
- `family_id uuid FK families`
- `product_id uuid FK products`
- `minimum_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (minimum_quantity >= 0)`
- `unit text NULL`
- `auto_add_to_shopping boolean NOT NULL DEFAULT false`
- timestamps
- Unique `(family_id,product_id)`.

## 4. Tasks

### tasks
- `id uuid PK`
- `family_id uuid FK families NULL` — null only for private tasks
- `visibility text CHECK IN ('PRIVATE','FAMILY')`
- `title text NOT NULL`
- `description text NULL`
- `creator_id uuid FK users`
- `status text CHECK IN ('NEW','IN_PROGRESS','COMPLETED','CANCELLED')`
- `priority text CHECK IN ('LOW','MEDIUM','HIGH','URGENT')`
- `due_at timestamptz NULL`
- `completed_at timestamptz NULL`
- `version integer NOT NULL DEFAULT 1`
- timestamps and `deleted_at`
- CHECK: FAMILY visibility requires a non-null family_id.

### task_assignees
- `id uuid PK`
- `task_id uuid FK tasks`
- `user_id uuid FK users`
- `assigned_by uuid FK users`
- `created_at`
- Unique `(task_id,user_id)`.

### task_checklists
- `id uuid PK`
- `task_id uuid FK tasks`
- `title text NOT NULL`
- `is_completed boolean NOT NULL DEFAULT false`
- `sort_order integer NOT NULL DEFAULT 0`
- timestamps.

### task_comments
- `id uuid PK`
- `task_id uuid FK tasks`
- `user_id uuid FK users`
- `body text NOT NULL`
- timestamps and `deleted_at`.

### task_recurrences
- `id uuid PK`
- `task_id uuid FK tasks UNIQUE`
- `rrule text NOT NULL`
- `timezone text NOT NULL`
- `next_run_at timestamptz NULL`
- `active boolean NOT NULL DEFAULT true`
- timestamps.

## 5. Calendar and reminders

### events
- `id uuid PK`
- `family_id uuid FK families NULL`
- `visibility text CHECK IN ('PRIVATE','FAMILY')`
- `title text NOT NULL`
- `description text NULL`
- `start_at timestamptz NOT NULL`
- `end_at timestamptz NULL`
- `all_day boolean NOT NULL DEFAULT false`
- `timezone text NOT NULL`
- `created_by uuid FK users`
- timestamps and `deleted_at`
- CHECK: `end_at IS NULL OR end_at >= start_at`; FAMILY requires family_id.

### event_participants
- `id uuid PK`
- `event_id uuid FK events`
- `user_id uuid FK users`
- `created_at`
- Unique `(event_id,user_id)`.

### recurrence_rules
- `id uuid PK`
- `entity_type text CHECK IN ('EVENT','TASK')`
- `entity_id uuid NOT NULL`
- `rrule text NOT NULL`
- `timezone text NOT NULL`
- `next_run_at timestamptz NULL`
- `active boolean NOT NULL DEFAULT true`
- timestamps.
- Because entity_id references different tables, validate ownership and existence in the service layer or use separate recurrence tables.

### reminders
- `id uuid PK`
- `family_id uuid FK families NULL`
- `user_id uuid FK users NULL` — recipient
- `event_id uuid FK events NULL`
- `task_id uuid FK tasks NULL`
- `title text NULL`
- `remind_at timestamptz NOT NULL`
- `status text CHECK IN ('ACTIVE','SENT','CANCELLED','FAILED')`
- `created_by uuid FK users`
- timestamps.
- Require an event/task reference or a standalone title.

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

### notification_preferences
- `id uuid PK`
- `user_id uuid FK users`
- `channel text CHECK IN ('IN_APP','WEB_PUSH','TELEGRAM')`
- `enabled boolean NOT NULL DEFAULT true`
- timestamps
- Unique `(user_id,channel)`.

### notification_outbox
- `id uuid PK`
- `family_id uuid FK families NULL`
- `recipient_user_id uuid FK users`
- `event_type text NOT NULL`
- `channel text CHECK IN ('IN_APP','WEB_PUSH','TELEGRAM')`
- `payload jsonb NOT NULL`
- `idempotency_key text UNIQUE NOT NULL`
- `status text CHECK IN ('PENDING','PROCESSING','SENT','RETRY','FAILED','CANCELLED')`
- `attempts integer NOT NULL DEFAULT 0`
- `next_attempt_at timestamptz NOT NULL DEFAULT now()`
- `locked_at timestamptz NULL`
- `sent_at timestamptz NULL`
- `last_error_code text NULL`
- timestamps
- Index `(status,next_attempt_at)`.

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
