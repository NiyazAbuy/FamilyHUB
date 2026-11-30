# REST API Specification — Family Hub

Base path: `/api/v1`  
Content type: JSON, except audio upload. All protected routes require an authenticated application session. Family-scoped routes additionally require membership verification.

## 1. Response format

Success:
```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

Error:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input",
    "details": []
  }
}
```

HTTP status codes: 200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500.

Use pagination for collections. Validate all inputs with Zod. Do not expose stack traces.

## 2. Authentication

- `GET /auth/telegram` — initiate Telegram OIDC login and create state/nonce.
- `GET /auth/telegram/callback` — validate callback and create user/session.
- `POST /auth/logout` — revoke current session.
- `GET /auth/me` — current user profile and settings.

## 3. Families

- `POST /families` — `{ "name": "...", "timezone": "Europe/Moscow", "defaultCurrency": "RUB" }`
- `GET /families`
- `GET /families/:familyId`
- `PATCH /families/:familyId`
- `GET /families/:familyId/members`
- `POST /families/:familyId/invitations` — `{ "expiresInHours": 72 }`
- `POST /invitations/accept` — `{ "token": "..." }`
- `DELETE /families/:familyId/invitations/:invitationId`

Return the raw invitation token/link only to the authorized inviter. Do not implement family deletion or forced member removal until product rules are approved.

## 4. Shopping

- `GET /shopping-lists?familyId=...`
- `POST /shopping-lists` — `{ "familyId": "...", "title": "..." }`
- `GET /shopping-lists/:listId`
- `PATCH /shopping-lists/:listId`
- `DELETE /shopping-lists/:listId`
- `POST /shopping-lists/:listId/items` — `{ "name": "...", "productId": null, "quantity": "2", "unit": "...", "note": null }`
- `PATCH /shopping-items/:itemId`
- `DELETE /shopping-items/:itemId`
- `POST /shopping-items/:itemId/purchase` — requires `Idempotency-Key`; may accept actual quantity, unit, `addToInventory`, and lot details.
- `GET /products?query=...`
- `POST /products`
- `GET /shopping-templates`
- `POST /shopping-templates`
- `POST /shopping-templates/:templateId/apply`

Purchasing an item must not create a finance expense.

## 5. Inventory

- `GET /inventory?familyId=...&query=...`
- `GET /inventory/expiring?familyId=...&days=7`
- `GET /inventory/history?familyId=...&productId=...`
- `POST /inventory/lots` — requires `Idempotency-Key`.
- `PATCH /inventory/lots/:lotId` — metadata only; do not bypass the movement ledger.
- `POST /inventory/movements` — requires `Idempotency-Key`; accepts product, type, quantity, unit, FIFO strategy, and reason.
- `GET /inventory/settings`
- `PUT /inventory/settings/:productId`

All inventory mutations must be atomic and server-side.

## 6. Tasks

- `GET /tasks?familyId=...&status=...&assigneeId=...&from=...&to=...`
- `POST /tasks`
- `GET /tasks/:taskId`
- `PATCH /tasks/:taskId` — support version-based concurrency.
- `DELETE /tasks/:taskId`
- `POST /tasks/:taskId/assignees`
- `DELETE /tasks/:taskId/assignees/:userId`
- `GET /tasks/:taskId/comments`
- `POST /tasks/:taskId/comments`
- `POST /tasks/:taskId/checklists`
- `PATCH /task-checklists/:checklistId`
- `DELETE /task-checklists/:checklistId`
- `PUT /tasks/:taskId/recurrence`

## 7. Calendar and reminders

- `GET /events?familyId=...&from=...&to=...`
- `POST /events`
- `GET /events/:eventId`
- `PATCH /events/:eventId`
- `DELETE /events/:eventId`
- `POST /events/:eventId/participants`
- `DELETE /events/:eventId/participants/:userId`
- `PUT /events/:eventId/recurrence`
- `GET /reminders`
- `POST /reminders`
- `PATCH /reminders/:reminderId`
- `DELETE /reminders/:reminderId`

Recurring-series edits must explicitly specify scope: `THIS_OCCURRENCE`, `THIS_AND_FUTURE`, or `ALL`.

## 8. Finance

- `GET /expenses?familyId=...&from=...&to=...&categoryId=...`
- `POST /expenses`
- `PATCH /expenses/:expenseId`
- `DELETE /expenses/:expenseId`
- `GET /expense-categories`
- `POST /expense-categories`
- `GET /budgets`
- `POST /budgets`
- `PATCH /budgets/:budgetId`
- `GET /finance/summary?period=month&date=YYYY-MM-DD`

Expense creation is manual. Do not create expenses from purchase events.

## 9. Notes and activity

- `GET /notes?visibility=PRIVATE|FAMILY&query=...`
- `POST /notes`
- `GET /notes/:noteId`
- `PATCH /notes/:noteId`
- `DELETE /notes/:noteId`
- `GET /activity?familyId=...&entityType=...&actorId=...&from=...&to=...`

The server must verify private note ownership. Activity history is read-only for ordinary users.

## 10. Voice

- `POST /voice/transcribe` — multipart audio; validate size and MIME type.
- `POST /voice/parse` — `{ "voiceRequestId": "..." }`.
- `POST /voice/confirm` — `{ "voiceRequestId": "...", "items": [...] }`.

Parsing must not create shopping items. Only the explicit confirm endpoint may persist the reviewed items.

## 11. Push and Telegram

- `POST /push/subscribe`
- `DELETE /push/subscribe`
- `GET /notification-preferences`
- `PATCH /notification-preferences`
- `POST /webhooks/telegram` — verify webhook secret and deduplicate updates.

## 11.1 Realtime

- `GET /families/:familyId/realtime` — Server-Sent Events stream (`text/event-stream`). Requires a valid session and active membership in the family; returns 401/403 otherwise. Events are invalidation signals (`{ "entityType": "...", "entityId": "...", "change": "CREATED|UPDATED|DELETED" }`) without record contents; clients refetch through the regular API. Events about `PRIVATE` records are sent only to their owner. Responses must not be buffered or cached.

## 12. API-wide rules

- Verify family membership on every family-scoped route.
- Never trust a client-supplied family ID without checking membership and entity ownership.
- Use idempotency keys for operations where retries could cause duplicate effects.
- Use version/updatedAt preconditions for concurrent edits.
- Return a consistent error format.
- Do not expose stack traces or secrets.
