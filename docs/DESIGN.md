# UX/UI Specification — Family Hub

## 1. Product feel

Family Hub should feel calm, modern, friendly, and practical. Use a clean mobile-first layout, restrained natural accents, neutral surfaces, readable typography, and clear hierarchy. Avoid visual clutter.

## 2. Application language — mandatory

- The default user-facing language is Russian (`ru`).
- All navigation labels, buttons, forms, placeholders, validation errors, notifications, empty states, onboarding text, and help text must be written in natural Russian.
- Do not show English technical labels to end users.
- Keep all UI copy in a centralized localization layer using stable translation keys.
- Make the architecture ready for English (`en`) later, but do not make English the default.
- Dates, numbers, and currency must use locale-aware formatting.
- Database enum values, API fields, code identifiers, and internal keys remain English.

## 3. Themes

Support Light, Dark, and System. Use CSS variables/design tokens rather than hardcoding colors in components. Aim for WCAG AA contrast.

Implementation: the preference (`LIGHT`, `DARK`, `SYSTEM`) is stored in the user's profile and mirrored in the browser; an inline script applies it before the first paint. Theme-aware colors come only from the tokens in `src/app/globals.css`.

Visual direction:
- Light: warm off-white background, bright surfaces, graphite text, muted green accent.
- Dark: deep graphite background, elevated dark surfaces, soft light text, subdued green accent.
- Avoid gradients as a default styling technique.

## 4. Navigation

### Mobile
Bottom navigation (Phase 12):
1. Главная
2. Покупки
3. ＋ — a round button that opens the quick-add sheet
4. План — tasks, calendar events, birthdays, and personal reminders together
5. Ещё

The “Ещё” section (tiles in two columns) contains:
- Запасы
- Финансы
- Заметки
- История
- Семья
- Настройки
- Профиль

### Desktop
Sidebar with the family switcher, a «Добавить» button (the same quick-add sheet), primary sections, secondary sections, and the user profile.

### Quick add («＋»)
One sheet adds a shopping item, a task, an event, or a reminder. The type is preselected from the current screen (shopping → item, «План» → task) and can be switched. A shopping item is one line («молоко 2 л»); a task, event, or reminder is a title with an optional date and time. «Все поля» opens the complete task or event form with the typed values.

### Density
Screens lead with content, not controls: short headings without subtitles, rows instead of large cards, secondary filters in a sheet, secondary actions in a «⋯» menu. Empty groups are not shown.

### Sections not yet implemented
Sections planned for later phases appear in the navigation. Their pages state that the section is coming in a later version; they never show invented data.

## 5. Main routes

- `/` — home/dashboard
- `/shopping` — opens the list used last (or the most recently changed one)
- `/shopping/[listId]`
- `/shopping/lists` — all lists and the archive
- `/shopping/templates`, `/shopping/catalog`, `/shopping/history`
- `/inventory`
- `/inventory/expiring`
- `/plan` — feed by day; `/plan?view=month` — month grid with the selected day's list
- `/tasks/[taskId]`
- `/calendar/events/[eventId]`
- `/tasks`, `/calendar`, `/reminders` — redirect to «План»
- `/finance`
- `/notes`
- `/activity`
- `/settings`
- `/family`
- `/invite/[token]`

## 6. Home dashboard

Show a useful daily overview:
- today's events;
- tasks needing attention;
- active shopping items;
- products nearing expiration;
- recent important family activity.

Keep the dashboard compact. Summary cards should navigate to their relevant modules.

## 7. Key interaction requirements

### Shopping list
- A flat list in the order items were added — no grouping by category (owner decision, Phase 12). Purchased and cancelled items collapse into «Куплено и отменено» below.
- With several active lists, chips at the top switch between them; list actions, all lists, templates, catalog, and history are in the «⋯» menu.

### Add a shopping item
- The add field is fixed at the bottom of the list, within thumb reach, and in the quick-add sheet.
- One field: «молоко 2 л», «2 л молока», «яйца 10» set the name, quantity (default 1), and unit. Text that is not a quantity stays in the name.
- Category, unit, and note can be changed later in the item sheet.
- Support product search and free-text entries.
- Target: no more than two simple actions after opening the add flow.

### Mark as purchased
- Provide a quick “Куплено” action.
- If inventory tracking is enabled, offer actual quantity and optional lot/expiration details.
- Do not force an expiration date when unknown.
- Never create an expense automatically.

### Consume inventory
- Show available quantity and lots.
- Use FIFO by default.
- If a user selects a specific lot, show its remaining quantity.
- Insufficient stock must produce a clear Russian error and no partial mutation.

### «План»
- Feed: «Просрочено», today (always shown), then only the days that have something, up to 30 days ahead (60 after «Показать ещё»), then «Позже» and «Без срока».
- Within a day: all-day events and birthdays, then everything with a time in time order, then tasks without a time.
- Quick chips: Все · Мои · Задачи · События. Search, status, priority, assignee, and «Только личные» are in the «Фильтры» sheet; a status other than «Открытые» or a search shows a plain list of tasks.
- Month: six-week grid with dots (phones) or titles (wider screens), the selected day's entries below.

### Tasks
- Rows show title, due date or time, priority, status when in progress, and assignees; the circle on the left completes the task.
- Starting a task, comments, and checklist items are on the task page.
- Make comments and checklist items easy to access.
- Overdue status should be noticeable without turning the entire card into an aggressive warning.

### Voice input
- Show recording state clearly.
- Display recognized transcript and parsed item list.
- Let users edit names, quantities, and units.
- Save only after explicit confirmation.

## 8. Shared components

`AppShell`, `Sidebar`, `MobileNavigation`, `PageHeader`, `FamilySwitcher`, `UserAvatar`, `NotificationBell`, `SearchInput`, `FilterPanel`, `DatePicker`, `BottomSheet`, `Modal`, `ConfirmDialog`, `Toast`, `EmptyState`, `LoadingState`, `ErrorState`, `ShoppingListCard`, `ShoppingItemRow`, `ProductPicker`, `InventoryProductCard`, `InventoryLotList`, `ExpiryBadge`, `TaskCard`, `TaskStatusControl`, `TaskAssigneePicker`, `EventCard`, `ExpenseCard`, `BudgetProgress`, `VoiceInput`, `ActivityTimeline`.

## 9. Forms and feedback

- Use Russian validation messages.
- Show validation next to the relevant field.
- Do not discard entered data after a network error.
- Confirm destructive and irreversible actions.
- Use bottom sheets on mobile where appropriate; do not open a modal for every simple action.
- Provide keyboard navigation and accessible labels.
- Use clear Russian messages for offline/network failures and permission denial.

## 10. Responsive behavior and accessibility

- Support widths from 320 px.
- Avoid page-level horizontal scrolling.
- Aim for touch targets of at least 44×44 px.
- Support reduced motion.
- Ensure visible focus states and adequate contrast.
- Never communicate status using color alone.

## 11. Required application states

Loading, empty, network error, access denied, no active family, offline, version conflict, success, notification permission denied, microphone permission denied.
