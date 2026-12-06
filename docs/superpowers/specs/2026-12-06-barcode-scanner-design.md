# Barcode scanner for inventory — design

Status: draft for owner approval (2026-12-06).
Source: owner idea 9 («Сканер штрихкодов для запасов»), refined in conversation.

## 1. Intent

Adding groceries and household goods to «Запасы» is tedious when every name is typed by hand. Pointing the phone camera at a barcode should fill in the product, so only the quantity and the expiry date are left. While putting purchases away, the price can be entered too, so it is counted in «Финансы» without a second trip to another screen.

## 2. Decisions made with the owner

- The scanner is for inventory.
- The product name comes from the family's own memory first (barcodes the family has saved before), then from the open database Open Food Facts. Only the barcode digits are sent there.
- Recognition uses a WebAssembly library (`barcode-detector`, based on `zxing-wasm`; it switches to the browser's built-in `BarcodeDetector` where one exists, e.g. Chrome on Android). The site's Content Security Policy allows WebAssembly for this (option A).
- The stock-in form gets a price: when filled, the purchase is recorded as an expense.

## 3. Proposals (stated to the owner)

- Scan buttons in two places: the «Добавить в запасы» form, and the inventory search (a known product opens its page for «Использовать»; an unknown one opens «Добавить в запасы» prefilled).
- One product can have many barcodes (different brands of «Молоко»); a barcode belongs to one product per family. The name from Open Food Facts is a suggestion in the name field: the user can shorten it or pick an existing catalog product, and the barcode is remembered for the product actually chosen.
- The expense created from the price: amount = the price entered, date = today (family time zone), paid by = the current user, category chosen in the form (default «Продукты» if the family has it), comment = the product name.

## 4. Goals, non-goals, anti-goals

Goals:
- Scan → product filled in, on iPhone Safari (browser and installed PWA) and Android Chrome.
- A second scan of the same barcode is recognized instantly from the family's memory, without the internet database.
- Price at stock-in becomes one expense, exactly once even if the request is retried.

Non-goals (first release):
- Scanning in the shopping list or to mark items purchased.
- QR codes and receipts (fiscal receipt QR) — a separate idea.
- Fetching prices from shops; remembering the last price.
- Torch control, zoom, multi-barcode scanning.
- A shared (cross-family) barcode cache.

Anti-goals:
- Camera frames or photos leave the phone.
- Anything other than barcode digits is sent to Open Food Facts (no user, family, or product data).
- An expense created without the user typing a price, or created twice.
- The rule «finance records are entered manually; purchasing an item does not create an expense» is weakened: the expense appears only from a price the user typed into this form.

## 5. Constraints and security changes

- **CSP:** `script-src` gains `'wasm-unsafe-eval'` (allows compiling WebAssembly; `eval` of JavaScript stays forbidden). The `.wasm` file is served from our own origin (`/vendor/zxing/zxing_reader.wasm`, copied from `node_modules` at build time); `connect-src 'self'` stays, nothing is loaded from a CDN.
- **Permissions-Policy:** `camera=()` becomes `camera=(self)`; microphone, geolocation, payment, usb stay disabled.
- **Outbound request from the server** to `https://world.openfoodfacts.org/api/v2/product/{code}.json` with a 3-second timeout and a generic `User-Agent` (`FamilyHub/1.0 (self-hosted)`); results cached in memory for 24 hours; can be switched off with `OPEN_FOOD_FACTS_ENABLED=false` (E2E and CI run with it off).
- Camera access needs HTTPS (production has it) and the user's permission; the scanner explains what to do when permission is denied.
- 1 GB server: lookups are tiny; the WebAssembly runs on the phone.

## 6. Approaches considered (recognition)

| | Approach | Trade-offs |
|---|---|---|
| **A (chosen)** | `barcode-detector` ponyfill over `zxing-wasm` | Fast and robust on phone cameras, maintained, uses native `BarcodeDetector` when present; needs `'wasm-unsafe-eval'` and a ~1 MB file loaded only when the scanner opens. |
| B | `@zxing/browser` (pure JavaScript) | No CSP change, but in maintenance mode, slower and weaker in poor light. |
| C | Native `BarcodeDetector` only | Not available in iPhone Safari — dropped. |

## 7. Design

### 7.1 Data (one migration)

`product_barcodes`
- `id`, `family_id`, `product_id` (composite FK to `products`, `ON DELETE CASCADE`), `code text` (6–14 digits: EAN-8, EAN-13, UPC-A/E, ITF-14), `created_by`, `created_at`, `updated_at`.
- Unique `(family_id, code)`; index `(family_id, product_id)`.
- Saving a code that already belongs to another product of the family moves it to the new product.

No new columns elsewhere. The expense uses the existing `expenses` table and its `(family_id, idempotency_key)` uniqueness.

### 7.2 Server

- `barcodes.service.ts`
  - `lookupBarcode(db, userId, familyId, code)` → `{ code, product: { id, name, unit } | null, suggestion: { name } | null }`: the family's own mapping first; otherwise Open Food Facts (name from `product_name_ru`, then `product_name`, plus `brands` and `quantity` when present, trimmed to the catalog name limit).
  - `rememberBarcode(tx, familyId, userId, productId, code)` — upsert, used inside stock-in.
- `open-food-facts.ts` — the HTTP client (timeout, in-memory cache, response validated with Zod). Any failure means no suggestion; it is logged as a warning with the status only.
- Stock-in (`inventory.service.ts`, `stockInSchema`): new optional fields `barcode` (attached to the resulting product), `price` (`moneySchema`) and `expenseCategoryId`. With a price, the same transaction creates the expense with idempotency key `stock-in:<operation key>`; a replayed stock-in creates nothing new.
- API: `GET /api/v1/families/{familyId}/barcodes/{code}` (membership checked, rate limit 30 per minute per user, `400` for a malformed code). Stock-in endpoint unchanged apart from the new fields.

### 7.3 Screens

- `BarcodeScannerSheet` (`src/components/inventory/barcode-scanner.tsx`): full-height sheet with the rear camera (`facingMode: "environment"`), a viewfinder frame, «Наведите камеру на штрихкод», «Ввести цифры вручную» (numeric field) and «Отмена». Stops the camera when closed. States: starting camera, scanning, permission denied («Разрешите доступ к камере: Настройки → Safari → Камера» / browser site settings), no camera, recognition library failed to load. The ponyfill is loaded with `import()` only when the sheet opens.
- «Добавить в запасы» form: a scan button next to «Название»; after a scan — known product: name and unit set; unknown: the suggestion fills the name (editable) with catalog suggestions below; a chip «Штрихкод 4601234567890 ✕» shows what will be remembered. New fields «Цена» (optional) and, when a price is typed, «Категория расхода» with the hint «Покупка добавится в расходы».
- Inventory search: a scan icon inside the search field.
- Copy only in `messages/ru.json`; 44 px targets; works at 320 px; Light/Dark.

### 7.4 Tests

- Unit: code validation; Open Food Facts response parsing (Russian name first, brand and quantity, empty product → null).
- Integration: barcode remembered on stock-in and found by lookup; moved when saved for another product; other families cannot see it; stock-in with a price creates exactly one expense (also when replayed with the same key) with the chosen category, date and payer; without a price — none; lookup with Open Food Facts mocked (hit, miss, timeout).
- E2E (desktop, 320 px): manual code entry in the scanner (the camera is not available headless) → unknown code → name typed → saved with price → the expense is in «Финансы» → the same code next time fills the product. Headers: CSP contains `'wasm-unsafe-eval'`, Permissions-Policy `camera=(self)`.

### 7.5 Documentation

`docs/DATABASE.md`, `docs/API.md`, `docs/ARCHITECTURE.md` (security headers, outbound request), `docs/DESIGN.md` (inventory flows), `DESIGN.md` (scanner sheet), `docs/DEVELOPMENT_PLAN.md`, `.env.production.example` (`OPEN_FOOD_FACTS_ENABLED`), CLAUDE.md §3 is unchanged (expenses still come only from what the user types).

## 8. Left to the builder

- Viewfinder styling within `DESIGN.md`; scan throttle (e.g. 6–10 frames per second).
- Whether a successful scan vibrates (`navigator.vibrate`, where supported).
- Exact Open Food Facts fields beyond the name.
