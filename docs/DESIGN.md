# UX/UI Specification — Family Hub

This document is the UX specification: behavior, navigation, screens, flows, and required states. The visual language (tokens, typography, component conventions, depth, invariants, known gaps) is described in the root [`DESIGN.md`](../DESIGN.md), which design tools read; token values live in `src/app/globals.css`. How design plugins are used in this repository: `CLAUDE.md`, section 10.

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

Implementation: the preference (`LIGHT`, `DARK`, `SYSTEM`) is stored in the user's profile and mirrored in the browser; an inline script applies it before the first paint. Theme-aware colors come only from the tokens in `src/app/globals.css`, including the status colors `destructive` (errors), `warning` (expiring soon, low stock, high priority), `info` (reminders), and the category color `birthday`.

Visual direction:
- Light: warm off-white background, bright surfaces, graphite text, muted green accent.
- Dark: deep graphite background, elevated dark surfaces, soft light text, subdued green accent.
- Avoid gradients as a default styling technique.

## 4. Navigation

### Mobile
Bottom navigation (Phase 12):
1. Сегодня
2. Покупки
3. ＋ — a round button that opens the quick-add sheet
4. План — tasks, calendar events, birthdays, and personal reminders together
5. Ещё

The “Ещё” section (tiles in two columns) contains:
- Вишлист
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
One sheet adds a shopping item, a task, an event, or a reminder. The type is preselected from the current screen (shopping → item, «План» → task) and can be switched. «Все поля» opens the complete task or event form with the typed values.

- Shopping: one line, several items separated by commas, semicolons or new lines («молоко 2 л, хлеб, яйца 10»); the items are shown before adding; names already in the list are skipped and reported.
- Task, event, reminder: a phrase is read for the date («сегодня», «завтра», «в пятницу», «10 декабря», «25 числа», «01.02»), the time («в 18:00», «в 7 вечера»), repetition («каждый день», «каждый понедельник», «по средам», «каждый месяц», «каждое 5 число») and «срочно». The result («Будет добавлено: «Оплатить квартиру» · пт, 25 декабря · Каждый месяц») is shown before saving; a date or time picked by hand wins.
- PWA shortcuts (long press on the installed icon): «Добавить покупку» (`/shopping?add=item`) and «Новая задача» (`/plan?add=task`).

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
- `/wishlists` — opens the user's own wishlist; `/wishlists/[wishlistId]` — any list of the family
- `/activity`
- `/settings`
- `/family`
- `/invite/[token]`

## 6. «Сегодня» (home)

Phase 12B. Opening the app shows what matters now:
- a short summary row: overdue tasks, tasks for today, items to buy, expiring lots (each links to its section; zero counts are hidden);
- «Важно»: overdue tasks, everything dated today (events, tasks, personal reminders), and urgent or high-priority tasks due within a week or without a date; a task is completed right from the row;
- «Скоро»: events and birthdays of the next 14 days with «завтра», «через 3 дня» or the date;
- «Купить»: the items of the list «Покупки» opens on, as chips linking to it;
- a slim invitation hint while the family has one member.

Empty blocks are hidden; with nothing at all, «Всё спокойно». Phones show the blocks one under another, tablets two columns, desktops three. Changes by other members refresh the page.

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

### In the store (2026-12, owner request)
- Swipe an item left to delete it — no confirmation; «… удалено · Отменить» for 5 seconds. Works for items to buy, the basket and «Куплено и отменено», which also has «Очистить купленное». The same swipe deletes tasks and reminders in «План» and notes.
- After «Куплено» a toast «Молоко куплено» offers a price field and «Отменить».
- Long press (right click on a computer) selects items; a bar «Выбрано: N» offers «Купить», «Удалить», «Отмена».
- While the on-screen keyboard is open the bottom navigation hides and the add field sits at the bottom edge (no jerking); on Android the page resizes with the keyboard.

### Prices and «Записать покупку» (2026-12, owner decision)
- Suggestions in the add field show the last price paid («Кефир · 99,95 ₽»). Active items show «≈ 180 ₽», and above the list «Примерно 1 240 ₽ · цены известны для 8 из 10».
- A bought item moves to «В корзине · N» (not to «Куплено и отменено»): a price field (optional, saved on leaving the field), «Вернуть в список», and the name opens the item sheet — renaming there is «Купил другое».
- «Записать покупку» (in the basket header) opens a sheet with the bought items and their prices, «Сумма по товарам: …», «Итог чека» (prefilled with that sum, or empty), «Категория расхода» («Продукты» by default). Saving records one expense; the items move to «Куплено и отменено». Marking «Куплено» alone never creates an expense.

### Mark as purchased
- Provide a quick “Куплено” action.
- If inventory tracking is enabled, offer actual quantity and optional lot/expiration details.
- Do not force an expiration date when unknown.
- Never create an expense automatically.

### Barcode scanner (inventory)
- «Добавить в запасы» has a scan button next to «Товар»; the inventory search has one inside the search field.
- The scanner sheet shows the rear camera with a frame and «Наведите камеру на штрихкод»; a recognised code closes it (with a short vibration where supported). «Цифры штрихкода» + «Найти» work without a camera; without permission the sheet explains where to allow it (iPhone: Настройки → Safari → Камера).
- After a scan in the form: a known code fills the product («Товар найден по штрихкоду»); an unknown code fills the name from Open Food Facts («Название из открытой базы Open Food Facts — проверьте его») or asks for it («Новый штрихкод: введите название…»). A chip «Штрихкод …» with ✕ shows the code that will be remembered for the chosen product.
- From the search: a known code opens the product page («Использовать» is there); an unknown one opens «Добавить в запасы» with the code.
- «Цена покупки» (optional) in the stock-in form: when filled, «Категория расхода» appears («Продукты» by default if the family has it) with the hint «Покупка добавится в расходы»; saving records one expense. Without a price nothing goes to «Финансы» (owner decision 2026-12-06: the expense comes only from a price the user typed).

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

### Telegram bot without commands
- A keyboard under the text field (always shown) opens the four sections: «Сегодня», «Покупки», «Задачи», «Напоминания»; the field hint is «Напишите, что купить…». It is installed when the account is linked, on `/start` and `/menu`.
- Each section is one message; its buttons redraw that message instead of sending new ones. «Покупки»: one «☐ Молоко — 2 л» button per item (a press marks it bought), «‹ Дача» / «Хозтовары ›» between lists, «Обновить», «Открыть». «Задачи»: «✓» per task, «Мои» / «Все». «Сегодня»: overdue and today with «✓», «Купить N», the family when there are several. «Напоминания»: the list and «Открыть план».
- Any other text is a shopping entry, read like the app's add field («молоко 2 л, хлеб, яйца 10») and added to the most recently changed list (a list «Покупки» is created when there is none). The answer replies to the message: «Добавлено в «Продукты»: …», «Уже в списке: …», with «✕ Молоко» per added item, «В другой список» (several lists) and «Это задача», which turns the original message into a task with the date read from the phrase.

### «Вишлист»
- Every member has a wishlist the whole family sees; adults also keep lists for people without an account («Список для ребёнка»: a child, a grandmother).
- Chips at the top switch between «Мой», the other members (with avatars) and the person lists; «⋯» on a person list renames or deletes it.
- A grid of photo cards (two per row on phones, three from `sm`): photo, name (two lines at most), price in the family currency. Without a photo the card shows a gift icon and «Без фото».
- A card opens a sheet: the big photo, price, comment, «Где купить: ozon.ru». The owner (or any member, for a person list) has «Изменить», «Получено» / «Вернуть в вишлист», «Удалить». Others have «Я подарю» / «Не буду дарить» and see «Подарит: Анна» on wishes someone else took; the owner of a member's list never sees any of it.
- The add/edit form: photo (camera or gallery, downsized on the phone), «Название», «Цена», «Ссылка на товар», «Комментарий». The wish is saved before the photo: if the photo upload fails, the form stays open with everything typed and offers «Загрузить фото ещё раз».
- Received wishes collapse into «Получено · N» below the grid.

### Sign-in from inside Telegram
- Links tapped in Telegram open in Telegram's in-app browser, where Telegram's own sign-in page («Продолжить с Telegram») does not complete on iOS. When the login page or an invitation (signed out) is opened there, a hint above the sign-in button says «Откройте страницу в Safari или Chrome», explains the «⋯» → «Открыть в Safari» / «Открыть в браузере» menu, and offers «Скопировать ссылку» (the link is shown in a field when the clipboard is blocked). The sign-in button stays.
- Detection: `window.TelegramWebviewProxy`, or «Telegram» in the user agent. Regular browsers and the installed app see nothing.

### Telegram and notification settings (Phase 12C)
- A notification in Telegram can be acted on without opening the app: «✓ Сделано», «Через час», «Завтра». After a press the buttons give way to the outcome («✓ Сделано», «⏰ Отложено до 14:30»); «Открыть в Family Hub» stays.
- Task form: one switch «Напоминать, пока не отмечу» (on by default).
- New shopping items arrive as one message per list: «Новое в списке «Продукты»», then «Анна: Молоко 2 л, Хлеб» and «Всего купить: 5». Names are shown without verbs, so no grammatical gender is needed.
- Settings → «Когда присылать»: «Утренняя сводка» with a time, «Тихие часы» with «С» and «До», «Новые покупки». Each change is saved at once and confirmed with «Сохранено»; a refused change restores the previous value.

## 8. Shared components

`AppShell`, `Sidebar`, `MobileNavigation`, `PageHeader`, `FamilySwitcher`, `UserAvatar`, `NotificationBell`, `SearchInput`, `FilterPanel`, `DatePicker`, `BottomSheet`, `Modal`, `ConfirmDialog`, `Toast`, `EmptyState`, `LoadingState`, `ErrorState`, `ShoppingListCard`, `ShoppingItemRow`, `ProductPicker`, `InventoryProductCard`, `InventoryLotList`, `ExpiryBadge`, `TaskCard`, `TaskStatusControl`, `TaskAssigneePicker`, `EventCard`, `ExpenseCard`, `BudgetProgress`, `VoiceInput`, `ActivityTimeline`.

Avatars show the member's Telegram profile photo when Telegram provided one, and the initials otherwise (also when the photo fails to load). They appear in the shell, the profile, the family members list, task assignees, and comments.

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
