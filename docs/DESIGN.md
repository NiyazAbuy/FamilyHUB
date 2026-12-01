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
Bottom navigation:
1. Главная
2. Покупки
3. Задачи
4. Календарь
5. Ещё

The “Ещё” section contains:
- Запасы
- Финансы
- Заметки
- История
- Настройки
- Семья

### Desktop
Sidebar with primary sections, family switcher, and user profile.

### Sections not yet implemented
Sections planned for later phases appear in the navigation. Their pages state that the section is coming in a later version; they never show invented data.

## 5. Main routes

- `/` — home/dashboard
- `/shopping`
- `/shopping/[listId]`
- `/inventory`
- `/inventory/expiring`
- `/tasks`
- `/tasks/[taskId]`
- `/calendar`
- `/reminders`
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

### Add a shopping item
- Make the add action immediately accessible.
- Required fields: item name and quantity (default 1).
- Category, unit, and note are optional.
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

### Tasks
- Cards show title, assignee, due date, priority, and status.
- Provide quick actions to start and complete.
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
