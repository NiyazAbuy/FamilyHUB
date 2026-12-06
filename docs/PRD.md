# Product Requirements Document — Family Hub

## 1. Product vision

Family Hub is a private family organization system that brings shopping, household inventory, tasks, calendar events, reminders, notes, and family expenses into one PWA.

It is not a social network or public community. Its primary use case is helping two or more family members coordinate everyday household life.

## 2. Product goals

- Reduce forgotten and duplicate purchases.
- Track what is currently available at home and when it expires.
- Assign household tasks and track progress.
- Keep family events and reminders in one place.
- Maintain simple manual expense and budget tracking.
- Deliver reminders through convenient channels.
- Add shopping items quickly using voice input or templates.

## 3. Out of scope for the MVP

- Full accounting, banking integrations, or automatic bank transaction imports.
- E-commerce and payment processing.
- Automatic receipt recognition.
- Full offline-first editing and conflict synchronization.
- Family chat or social feed.
- Voice control of every module.
- Native iOS/Android applications.

## 4. Users and access model

### Family member
A user signs in through Telegram Login/OIDC and either creates a family space or joins one using an invitation.

All family members have equal permissions for ordinary shared records: read, create, update, and delete. Record authorship must remain visible in the activity history.

Private records belong to an individual user and must not be visible to other family members.

### Family space
- A user may belong to more than one family.
- The UI provides a family switcher.
- Every shared record is scoped to a `family_id`.
- Invitations are single-use, expire after a configured TTL, and can be revoked.
- Family deletion and forced member removal require a separately approved product rule; do not implement these actions in the MVP.

## 5. Core user journeys

1. A user signs in through Telegram and creates a family.
2. The user invites another person; that person signs in and joins.
3. One member adds an item to a shared shopping list; the other sees the update without refreshing.
4. After shopping, a member marks an item as purchased and may record the actual quantity in inventory lots.
5. A member adds an inventory lot with quantity and expiration date.
6. Inventory is consumed using FIFO by default; the system prevents overspending stock.
7. A member creates a task, assigns one or more people, and sets a due date and priority.
8. An assignee updates status, comments, and checklist items.
9. The family creates calendar events and reminders.
10. A member manually enters an expense and views monthly summaries.
11. A member creates a private or family note.
12. A member speaks a shopping list; the app displays recognized items for review before saving.

## 6. Functional requirements

### Authentication and families
- FR-AUTH-01: Telegram Login/OIDC sign-in.
- FR-AUTH-02: User profile and settings.
- FR-FAM-01: Create a family space.
- FR-FAM-02: Invite by single-use link/code with TTL.
- FR-FAM-03: Accept and revoke invitations.
- FR-FAM-04: Switch active family.
- FR-FAM-05: Verify membership server-side on every family-scoped request.
- FR-FAM-06: Private records are inaccessible to other family members.

### Shopping
- FR-SHOP-01: Multiple shopping lists per family.
- FR-SHOP-02: Add catalog products or free-text items.
- FR-SHOP-03: Quantity, unit, category, and optional note.
- FR-SHOP-04: Statuses `ACTIVE`, `PURCHASED`, `CANCELLED`.
- FR-SHOP-05: Realtime updates for family members.
- FR-SHOP-06: Reusable shopping templates.
- FR-SHOP-07: Purchase history.
- FR-SHOP-08: Duplicate and retry protection.

### Household inventory
- FR-INV-01: Track separate inventory lots.
- FR-INV-02: Each lot stores quantity, unit, received date, and optional expiration date.
- FR-INV-03: Stock-in, stock-out, adjustment, and expired-stock write-off.
- FR-INV-04: FIFO consumption by default.
- FR-INV-05: Never allow negative inventory.
- FR-INV-06: Configure minimum stock thresholds.
- FR-INV-07: Offer adding an item to shopping when stock reaches its minimum.
- FR-INV-08: Maintain an inventory movement ledger.
- FR-INV-09: Update lot balance and movement ledger atomically.
- FR-INV-10: Retried requests must not apply a movement twice.

### Tasks
- FR-TASK-01: Title and description.
- FR-TASK-02: One or more assignees.
- FR-TASK-03: Due date, priority, and status.
- FR-TASK-04: Comments and checklist items.
- FR-TASK-05: Recurring tasks.
- FR-TASK-06: Filters by assignee, status, due date, and priority.
- FR-TASK-07: Private and family tasks.
- FR-TASK-08: Notifications on assignment and before due dates.

Statuses: `NEW`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`. A task is overdue when its due date is in the past and its status is not completed or cancelled.

### Calendar
- FR-CAL-01: Private and family events.
- FR-CAL-02: Start/end date-time, all-day events.
- FR-CAL-03: Participants and reminders.
- FR-CAL-04: Month, week, and agenda views.
- FR-CAL-05: Annual birthdays.
- FR-CAL-06: Store recurrence rules; do not pre-generate an unlimited number of future instances.

### Reminders and notifications
- FR-NOT-01: In-app notifications.
- FR-NOT-02: Web Push.
- FR-NOT-03: Telegram Bot notifications.
- FR-NOT-04: Per-user channel preferences.
- FR-NOT-05: Multiple reminders per event/task.
- FR-NOT-06: Background delivery through an outbox/worker.
- FR-NOT-07: Retries with backoff and idempotency.
- FR-NOT-08: Telegram direct messages only for users who have initiated the bot using `/start`.

### Finance
- FR-FIN-01: Manually create expenses.
- FR-FIN-02: Amount, currency, category, payer, date, and note.
- FR-FIN-03: Overall and category budgets.
- FR-FIN-04: Category reports and spending trends.
- FR-FIN-05: Marking an item purchased must not create an expense by itself. An expense is created only from an amount the user confirmed: a price at stock-in, or «Записать покупку» (receipt total or the sum of item prices) in a shopping list (owner decision 2026-12-06).
- FR-FIN-06: Store monetary amounts using exact decimal types.

The family has a configurable default currency. Initial default: `RUB`.

### Voice input
- FR-VOICE-01: Record or upload audio.
- FR-VOICE-02: Server-side speech-to-text.
- FR-VOICE-03: Parse transcript into shopping items.
- FR-VOICE-04: Show an editable review screen.
- FR-VOICE-05: Save only after explicit user confirmation.
- FR-VOICE-06: Temporary audio storage with a retention/expiry policy.
- FR-VOICE-07: Voice input is limited to shopping in the MVP.

### Notes and activity history
- FR-NOTE-01: Private and family notes.
- FR-NOTE-02: Title, body, tags, category, pinning.
- FR-NOTE-03: Search notes.
- FR-ACT-01: Record important actions with actor and timestamp.
- FR-ACT-02: Ordinary users cannot edit the activity log.
- FR-ACT-03: Never log secrets or private note contents.

## 7. Non-functional requirements

- Mobile-first; support viewport widths from 320 px.
- Russian is the default application language.
- Architecture must support adding English localization later.
- Light, Dark, and System themes.
- Target p95 under 500 ms for typical internal API operations, excluding external provider latency.
- Realtime updates should normally appear within 2 seconds on a stable connection.
- Target home-page LCP under 2 seconds on a good connection.
- Paginate long lists and activity history.
- Maintain regular database backups.
- Errors must not silently discard user input.
- Basic offline support is limited to caching the static application shell.

## 8. MVP acceptance criteria

1. Two users can sign in through Telegram and join the same family.
2. Shopping list changes synchronize between both users.
3. A product can have multiple inventory lots with different expiration dates.
4. FIFO consumption updates lot balances and the movement ledger correctly.
5. The system prevents over-consumption and duplicate movement processing.
6. Tasks can be assigned to family members and have statuses/comments.
7. Events and reminders can be created and processed.
8. Notifications are delivered through enabled and available channels.
9. Manual expenses appear correctly in summaries.
10. Private notes are not visible to other family members.
11. Cross-family access attempts are denied.
12. Core flows work on mobile screens and are covered by automated tests.
