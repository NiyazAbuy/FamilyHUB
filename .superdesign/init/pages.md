# Pages — component dependency trees

> Superdesign init file for Family Hub. Generated 2026-12-03 from the repository; regenerate when the files below change. Visual rules: `DESIGN.md`; behavior: `docs/DESIGN.md`.

Every page below also renders inside the shared layout chain: `src/app/layout.tsx` → `src/app/(app)/layout.tsx` → `src/components/app-shell/app-shell.tsx` (see `layouts.md`). Imports are traced recursively through `src/app` and `src/components`; `src/lib`, `src/server` and `src/i18n` files are listed but not traced (data access, validation, helpers). Use each tree as the candidate set for `--context-file`, then trim under the payload budget; always add `src/app/globals.css` and `DESIGN.md`.

## `/` — «Сегодня» (home)

Entry: `src/app/(app)/page.tsx`

Dependencies:

- src/app/(app)/today-view.tsx
  - src/app/(app)/plan/plan-rows.tsx
    - src/app/(app)/calendar/calendar-shared.tsx
      - src/app/(app)/shopping/shopping-shared.tsx
        - src/lib/shopping.ts (not traced)
      - src/app/(app)/tasks/tasks-shared.tsx
        - src/app/(app)/shopping/shopping-shared.tsx (see above)
        - src/components/shared/user-avatar.tsx
          - src/components/shared/avatar-photo.tsx
          - src/lib/avatar.ts (not traced)
        - src/components/ui/button.tsx
        - src/components/ui/input.tsx
        - src/components/ui/label.tsx
        - src/components/ui/sheet.tsx
        - src/lib/api/client.ts (not traced)
        - src/lib/inventory.ts (not traced)
        - src/lib/tasks.ts (not traced)
      - src/components/ui/button.tsx (see above)
      - src/components/ui/input.tsx (see above)
      - src/components/ui/label.tsx (see above)
      - src/components/ui/sheet.tsx (see above)
      - src/lib/api/client.ts (not traced)
      - src/lib/calendar.ts (not traced)
    - src/app/(app)/tasks/tasks-shared.tsx (see above)
    - src/lib/inventory.ts (not traced)
    - src/lib/tasks.ts (not traced)
  - src/app/(app)/shopping/shopping-shared.tsx (see above)
  - src/app/(app)/tasks/tasks-shared.tsx (see above)
  - src/components/realtime/use-family-events.ts
    - src/lib/realtime.ts (not traced)
  - src/lib/api/client.ts (not traced)
  - src/lib/calendar.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/lib/calendar.ts (not traced)
- src/lib/inventory.ts (not traced)
- src/lib/shopping.ts (not traced)
- src/lib/tasks.ts (not traced)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/events.service.ts (not traced)
- src/server/services/families.service.ts (not traced)
- src/server/services/inventory.service.ts (not traced)
- src/server/services/reminders.service.ts (not traced)
- src/server/services/shopping.service.ts (not traced)
- src/server/services/tasks.service.ts (not traced)

## `/shopping/[listId]` — Shopping list

Entry: `src/app/(app)/shopping/[listId]/page.tsx`

Dependencies:

- src/app/(app)/shopping/list-screen.tsx
  - src/app/(app)/shopping/[listId]/list-view.tsx
    - src/app/(app)/inventory/inventory-shared.tsx
      - src/app/(app)/shopping/shopping-shared.tsx
        - src/lib/shopping.ts (not traced)
      - src/components/ui/button.tsx
      - src/components/ui/input.tsx
      - src/components/ui/label.tsx
      - src/components/ui/sheet.tsx
      - src/lib/api/client.ts (not traced)
      - src/lib/shopping.ts (not traced)
    - src/app/(app)/shopping/[listId]/add-item-form.tsx
      - src/app/(app)/shopping/shopping-shared.tsx (see above)
      - src/components/ui/button.tsx (see above)
      - src/components/ui/input.tsx (see above)
      - src/lib/api/client.ts (not traced)
      - src/lib/shopping.ts (not traced)
    - src/app/(app)/shopping/[listId]/item-sheet.tsx
      - src/app/(app)/shopping/shopping-shared.tsx (see above)
      - src/components/ui/button.tsx (see above)
      - src/components/ui/input.tsx (see above)
      - src/components/ui/label.tsx (see above)
      - src/components/ui/sheet.tsx (see above)
      - src/lib/api/client.ts (not traced)
      - src/lib/shopping.ts (not traced)
    - src/app/(app)/shopping/[listId]/list-actions.tsx
      - src/app/(app)/shopping/shopping-shared.tsx (see above)
      - src/components/ui/button.tsx (see above)
      - src/components/ui/input.tsx (see above)
      - src/components/ui/label.tsx (see above)
      - src/components/ui/sheet.tsx (see above)
      - src/lib/api/client.ts (not traced)
    - src/app/(app)/shopping/shopping-shared.tsx (see above)
    - src/components/realtime/use-family-events.ts
      - src/lib/realtime.ts (not traced)
    - src/components/shared/states.tsx
    - src/components/ui/button.tsx (see above)
    - src/lib/api/client.ts (not traced)
  - src/server/services/catalog.service.ts (not traced)
  - src/server/services/shopping.service.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/lib/errors/app-error.ts (not traced)
- src/lib/validation/http.ts (not traced)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)

## `/plan` — План

Entry: `src/app/(app)/plan/page.tsx`

Dependencies:

- src/app/(app)/plan/plan-view.tsx
  - src/app/(app)/plan/plan-rows.tsx
    - src/app/(app)/calendar/calendar-shared.tsx
      - src/app/(app)/shopping/shopping-shared.tsx
        - src/lib/shopping.ts (not traced)
      - src/app/(app)/tasks/tasks-shared.tsx
        - src/app/(app)/shopping/shopping-shared.tsx (see above)
        - src/components/shared/user-avatar.tsx
          - src/components/shared/avatar-photo.tsx
          - src/lib/avatar.ts (not traced)
        - src/components/ui/button.tsx
        - src/components/ui/input.tsx
        - src/components/ui/label.tsx
        - src/components/ui/sheet.tsx
        - src/lib/api/client.ts (not traced)
        - src/lib/inventory.ts (not traced)
        - src/lib/tasks.ts (not traced)
      - src/components/ui/button.tsx (see above)
      - src/components/ui/input.tsx (see above)
      - src/components/ui/label.tsx (see above)
      - src/components/ui/sheet.tsx (see above)
      - src/lib/api/client.ts (not traced)
      - src/lib/calendar.ts (not traced)
    - src/app/(app)/tasks/tasks-shared.tsx (see above)
    - src/lib/inventory.ts (not traced)
    - src/lib/tasks.ts (not traced)
  - src/app/(app)/plan/reminder-shared.tsx
    - src/app/(app)/shopping/shopping-shared.tsx (see above)
    - src/components/ui/button.tsx (see above)
    - src/components/ui/input.tsx (see above)
    - src/components/ui/label.tsx (see above)
    - src/lib/api/client.ts (not traced)
    - src/lib/calendar.ts (not traced)
  - src/app/(app)/shopping/shopping-shared.tsx (see above)
  - src/app/(app)/tasks/tasks-shared.tsx (see above)
  - src/components/realtime/use-family-events.ts
    - src/lib/realtime.ts (not traced)
  - src/components/shared/states.tsx
  - src/components/ui/button.tsx (see above)
  - src/components/ui/input.tsx (see above)
  - src/components/ui/label.tsx (see above)
  - src/components/ui/sheet.tsx (see above)
  - src/lib/api/client.ts (not traced)
  - src/lib/calendar.ts (not traced)
  - src/lib/inventory.ts (not traced)
  - src/lib/tasks.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/lib/calendar.ts (not traced)
- src/lib/inventory.ts (not traced)
- src/lib/tasks.ts (not traced)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/events.service.ts (not traced)
- src/server/services/families.service.ts (not traced)
- src/server/services/reminders.service.ts (not traced)
- src/server/services/tasks.service.ts (not traced)

## `/tasks/[taskId]` — Task

Entry: `src/app/(app)/tasks/[taskId]/page.tsx`

Dependencies:

- src/app/(app)/tasks/[taskId]/task-view.tsx
  - src/app/(app)/shopping/shopping-shared.tsx
    - src/lib/shopping.ts (not traced)
  - src/app/(app)/tasks/tasks-shared.tsx
    - src/app/(app)/shopping/shopping-shared.tsx (see above)
    - src/components/shared/user-avatar.tsx
      - src/components/shared/avatar-photo.tsx
      - src/lib/avatar.ts (not traced)
    - src/components/ui/button.tsx
    - src/components/ui/input.tsx
    - src/components/ui/label.tsx
    - src/components/ui/sheet.tsx
    - src/lib/api/client.ts (not traced)
    - src/lib/inventory.ts (not traced)
    - src/lib/tasks.ts (not traced)
  - src/components/realtime/use-family-events.ts
    - src/lib/realtime.ts (not traced)
  - src/components/shared/user-avatar.tsx (see above)
  - src/components/ui/button.tsx (see above)
  - src/components/ui/input.tsx (see above)
  - src/components/ui/sheet.tsx (see above)
  - src/lib/api/client.ts (not traced)
  - src/lib/tasks.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/lib/errors/app-error.ts (not traced)
- src/lib/validation/http.ts (not traced)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/families.service.ts (not traced)
- src/server/services/tasks.service.ts (not traced)

## `/inventory` — Запасы

Entry: `src/app/(app)/inventory/page.tsx`

Dependencies:

- src/app/(app)/inventory/inventory-view.tsx
  - src/app/(app)/inventory/inventory-shared.tsx
    - src/app/(app)/shopping/shopping-shared.tsx
      - src/lib/shopping.ts (not traced)
    - src/components/ui/button.tsx
    - src/components/ui/input.tsx
    - src/components/ui/label.tsx
    - src/components/ui/sheet.tsx
    - src/lib/api/client.ts (not traced)
    - src/lib/shopping.ts (not traced)
  - src/app/(app)/inventory/to-shopping-sheet.tsx
    - src/app/(app)/shopping/shopping-shared.tsx (see above)
    - src/components/ui/button.tsx (see above)
    - src/components/ui/input.tsx (see above)
    - src/components/ui/label.tsx (see above)
    - src/components/ui/sheet.tsx (see above)
    - src/lib/api/client.ts (not traced)
    - src/lib/shopping.ts (not traced)
  - src/app/(app)/shopping/shopping-shared.tsx (see above)
  - src/components/realtime/use-family-events.ts
    - src/lib/realtime.ts (not traced)
  - src/components/shared/states.tsx
  - src/components/ui/button.tsx (see above)
  - src/components/ui/input.tsx (see above)
  - src/lib/api/client.ts (not traced)
  - src/lib/inventory.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/inventory.service.ts (not traced)

## `/inventory/[productId]` — Product stock

Entry: `src/app/(app)/inventory/[productId]/page.tsx`

Dependencies:

- src/app/(app)/inventory/[productId]/product-view.tsx
  - src/app/(app)/inventory/inventory-shared.tsx
    - src/app/(app)/shopping/shopping-shared.tsx
      - src/lib/shopping.ts (not traced)
    - src/components/ui/button.tsx
    - src/components/ui/input.tsx
    - src/components/ui/label.tsx
    - src/components/ui/sheet.tsx
    - src/lib/api/client.ts (not traced)
    - src/lib/shopping.ts (not traced)
  - src/app/(app)/inventory/inventory-view.tsx
    - src/app/(app)/inventory/inventory-shared.tsx (see above)
    - src/app/(app)/inventory/to-shopping-sheet.tsx
      - src/app/(app)/shopping/shopping-shared.tsx (see above)
      - src/components/ui/button.tsx (see above)
      - src/components/ui/input.tsx (see above)
      - src/components/ui/label.tsx (see above)
      - src/components/ui/sheet.tsx (see above)
      - src/lib/api/client.ts (not traced)
      - src/lib/shopping.ts (not traced)
    - src/app/(app)/shopping/shopping-shared.tsx (see above)
    - src/components/realtime/use-family-events.ts
      - src/lib/realtime.ts (not traced)
    - src/components/shared/states.tsx
    - src/components/ui/button.tsx (see above)
    - src/components/ui/input.tsx (see above)
    - src/lib/api/client.ts (not traced)
    - src/lib/inventory.ts (not traced)
  - src/app/(app)/inventory/to-shopping-sheet.tsx (see above)
  - src/app/(app)/shopping/shopping-shared.tsx (see above)
  - src/components/realtime/use-family-events.ts (see above)
  - src/components/ui/button.tsx (see above)
  - src/components/ui/input.tsx (see above)
  - src/components/ui/label.tsx (see above)
  - src/components/ui/sheet.tsx (see above)
  - src/lib/api/client.ts (not traced)
  - src/lib/inventory.ts (not traced)
  - src/lib/shopping.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/lib/errors/app-error.ts (not traced)
- src/lib/validation/http.ts (not traced)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/inventory.service.ts (not traced)

## `/finance` — Финансы

Entry: `src/app/(app)/finance/page.tsx`

Dependencies:

- src/app/(app)/finance/finance-view.tsx
  - src/app/(app)/finance/charts.tsx
  - src/app/(app)/finance/finance-shared.tsx
    - src/app/(app)/shopping/shopping-shared.tsx
      - src/lib/shopping.ts (not traced)
    - src/components/shared/user-avatar.tsx
      - src/components/shared/avatar-photo.tsx
      - src/lib/avatar.ts (not traced)
    - src/components/ui/button.tsx
    - src/components/ui/input.tsx
    - src/components/ui/label.tsx
    - src/components/ui/sheet.tsx
    - src/lib/api/client.ts (not traced)
    - src/lib/finance.ts (not traced)
  - src/app/(app)/finance/manage-sheet.tsx
    - src/app/(app)/finance/finance-shared.tsx (see above)
    - src/app/(app)/shopping/shopping-shared.tsx (see above)
    - src/components/ui/button.tsx (see above)
    - src/components/ui/input.tsx (see above)
    - src/components/ui/label.tsx (see above)
    - src/components/ui/sheet.tsx (see above)
    - src/lib/api/client.ts (not traced)
    - src/lib/finance.ts (not traced)
  - src/app/(app)/shopping/shopping-shared.tsx (see above)
  - src/components/realtime/use-family-events.ts
    - src/lib/realtime.ts (not traced)
  - src/components/shared/states.tsx
  - src/components/shared/user-avatar.tsx (see above)
  - src/components/ui/button.tsx (see above)
  - src/components/ui/sheet.tsx (see above)
  - src/lib/api/client.ts (not traced)
  - src/lib/finance.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/families.service.ts (not traced)
- src/server/services/finance.service.ts (not traced)

## `/notes` — Заметки

Entry: `src/app/(app)/notes/page.tsx`

Dependencies:

- src/app/(app)/notes/notes-view.tsx
  - src/app/(app)/notes/note-form.tsx
    - src/app/(app)/shopping/shopping-shared.tsx
      - src/lib/shopping.ts (not traced)
    - src/app/(app)/tasks/tasks-shared.tsx
      - src/app/(app)/shopping/shopping-shared.tsx (see above)
      - src/components/shared/user-avatar.tsx
        - src/components/shared/avatar-photo.tsx
        - src/lib/avatar.ts (not traced)
      - src/components/ui/button.tsx
      - src/components/ui/input.tsx
      - src/components/ui/label.tsx
      - src/components/ui/sheet.tsx
      - src/lib/api/client.ts (not traced)
      - src/lib/inventory.ts (not traced)
      - src/lib/tasks.ts (not traced)
    - src/components/ui/button.tsx (see above)
    - src/components/ui/input.tsx (see above)
    - src/components/ui/label.tsx (see above)
    - src/lib/api/client.ts (not traced)
  - src/app/(app)/shopping/shopping-shared.tsx (see above)
  - src/components/realtime/use-family-events.ts
    - src/lib/realtime.ts (not traced)
  - src/components/shared/states.tsx
  - src/components/ui/button.tsx (see above)
  - src/components/ui/input.tsx (see above)
  - src/components/ui/sheet.tsx (see above)
  - src/lib/api/client.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/notes.service.ts (not traced)

## `/settings` — Настройки

Entry: `src/app/(app)/settings/page.tsx`

Dependencies:

- src/app/(app)/settings/notification-channels.tsx
  - src/components/ui/button.tsx
  - src/components/ui/sheet.tsx
  - src/lib/api/client.ts (not traced)
- src/app/(app)/settings/notification-settings.tsx
  - src/app/(app)/settings/notification-channels.tsx (see above)
  - src/components/ui/input.tsx
  - src/lib/api/client.ts (not traced)
- src/app/(app)/settings/theme-picker.tsx
  - src/components/theme/theme-store.ts
    - src/lib/theme.ts (not traced)
  - src/lib/api/client.ts (not traced)
  - src/lib/theme.ts (not traced)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/components/ui/card.tsx
- src/server/auth/page-auth.ts (not traced)
- src/server/db/client.ts (not traced)
- src/server/services/channels.service.ts (not traced)
- src/server/services/settings.service.ts (not traced)

## `/more` — Ещё

Entry: `src/app/(app)/more/page.tsx`

Dependencies:

- src/components/app-shell/nav-items.ts (layout, see layouts.md)
- src/components/shared/page-shell.tsx (layout, see layouts.md)
- src/server/auth/page-auth.ts (not traced)
