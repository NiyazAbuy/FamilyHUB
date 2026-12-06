# Prices in shopping and «Записать покупку» — design

Status: approved by the owner (2026-12-06), including the rule change in §3. Receipt QR scanning is not wanted.

## 1. Intent

While writing the shopping list, the family sees remembered products with their last price and an estimate of the whole basket. In the shop a purchase is recorded in «Финансы» (category «Продукты») either price by price, when there is time, or with one receipt total, when there is not. Buying a slightly different product than planned must be easy and must keep the memory right.

## 2. Owner decisions (2026-12-06)

- Barcodes are recognized only from the family memory: Open Food Facts is switched off (`OPEN_FOOD_FACTS_ENABLED=false` on the server).
- Both ways of entering what was paid are needed: per item, or one receipt total.
- Purchases go to expenses in the category «Продукты».

## 3. Change to a fixed product rule (needs explicit approval)

CLAUDE.md §3 and `docs/PRD.md`: «Finance records are entered manually. Purchasing an item must not automatically create an expense.» New wording: «An expense is created only from amounts the user confirmed: a price typed at stock-in, or «Записать покупку» in a shopping list. Marking an item «Куплено» alone never creates an expense.»

## 4. Design

### 4.1 Price memory (no new table)

- The price of a bought item is stored in the existing `purchase_records.total_price` / `currency` (the line total: «Молоко, 2 шт — 180 ₽»).
- The remembered price of a product = the latest non-cancelled purchase record with a price for that product (via `shopping_items.product_id`), as a unit price (`total_price / quantity`, same unit). Prices typed at stock-in are not used for the memory in this release.
- Suggestions in the add field (`shopping-suggestions`) carry `lastUnitPrice` and `unit`. The list shows per item «≈ 180 ₽» (unit price × quantity) when known, and at the top «Примерно 1 240 ₽ · цены известны для 8 из 10».

### 4.2 Per item, in the shop

- «Куплено» works as now (one tap). Next to a bought item a small «Цена» field appears, prefilled with the estimate; editing it saves the line total to the purchase record. Not filling it is fine.
- «Купил другое»: in the item sheet of a bought item, the name can be changed (e.g. «Молоко Домик в деревне» instead of «Молоко Простоквашино»). The purchase record keeps the new name and points to the product actually bought (found or created in the catalog); the planned product's price memory is untouched, the bought one's is updated.

### 4.3 «Записать покупку»

- A button at the top of a list when it has bought items not yet recorded: «Записать покупку».
- The sheet shows the bought items and the sum of the prices entered («Сумма по товарам: 1 180 ₽»), and one field «Итог чека», prefilled with that sum (empty when no prices). The user keeps it or types the receipt total. Category: «Продукты» (created automatically if the family has none), changeable; date today; payer the user.
- Saving creates one expense (comment «Покупки: Продукты», the list title) and links the purchase records to it (`purchase_records.expense_id`, new nullable column + composite FK), so they are not offered again. Idempotent by a key per sheet opening.
- Undoing a purchase («Вернуть в список») of a recorded item does not change the expense (shown as a hint); the expense is edited in «Финансы».

### 4.4 Stock-in

- «Категория расхода» defaults to «Продукты», created if missing (same helper).

## 5. Non-goals

Receipt QR scanning, prices per shop, price history charts, splitting one receipt into several categories, automatic recording without «Записать покупку».

## 6. Tests

Unit: unit price from a line total and quantity; estimate formatting. Integration: memory from the latest priced purchase; «Купил другое» moves the price to the bought product; «Записать покупку» creates one expense with «Продукты» (created when missing), links records, a repeat with the same key creates nothing, recorded records are not offered again; other families get 404. E2E: add from a suggestion with a price → estimate; buy two items with prices, one without; record with the receipt total → expense in «Финансы».
