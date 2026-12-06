# Barcode Scanner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scan a barcode with the phone camera to fill the product in «Добавить в запасы» and in the inventory search, remembering barcodes per family and suggesting names from Open Food Facts; an optional price at stock-in becomes one expense.

**Architecture:** A `product_barcodes` table maps codes to catalog products per family; `barcodes.service.ts` looks codes up (family memory, then a server-side Open Food Facts client with timeout and cache); stock-in gains `barcode`, `price`, `expenseCategoryId` and writes the expense in its own transaction through a transaction-level finance helper; the browser scans with the `barcode-detector` ponyfill (zxing-wasm, self-hosted `.wasm`), loaded only when the scanner opens.

**Tech Stack:** Next.js 16, TypeScript strict, Drizzle + PostgreSQL 18, Zod, `barcode-detector` 3.x, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-barcode-scanner-design.md`

## Global Constraints

- Codes: 6–14 digits only (EAN-8, EAN-13, UPC-A/E, ITF-14); anything else → `VALIDATION_ERROR`.
- Only the digits go to Open Food Facts: `GET https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=product_name,product_name_ru,brands,quantity`, timeout 3000 ms, `User-Agent: FamilyHub/1.0 (self-hosted)`, in-memory cache 24 h, disabled by `OPEN_FOOD_FACTS_ENABLED=false` (default `true`; E2E sets `false`).
- Lookup endpoint rate limit: 30 per minute per user.
- CSP `script-src` adds `'wasm-unsafe-eval'`; `Permissions-Policy` `camera=(self)`, everything else unchanged. The `.wasm` is served from `/vendor/zxing/`, never from a CDN.
- An expense is created only when the user typed a price; once per stock-in idempotency key (expense key `stock-in:<key>`); date = today in the family time zone, `paidBy` = user, comment = product name.
- Copy only in `messages/ru.json`; 44 px targets; 320 px; Light/Dark.

## Review Focus

1. Camera permission denied or no camera (desktop, in-app browsers): the sheet must explain and still offer manual digits — Task 5 E2E denies the camera (no fake device) and enters digits manually.
2. Open Food Facts slow or down: the form must stay usable with an empty suggestion within ~3 s — Task 3 test with a fetch that never resolves expects `suggestion: null` after the timeout.
3. A barcode already linked to another product, scanned and saved under a different product: the mapping moves, nothing fails — Task 3 test.
4. Stock-in retried after a network error with the same key and a price: one lot, one expense — Task 3 test replays.
5. A misread code with letters or 20 digits typed manually: rejected with a clear message, not a server error — Task 2 unit test and Task 4 route test.

---

### Task 1: `product_barcodes` table

**Files:** Create `src/server/db/schema/barcodes.ts` (export in `index.ts`), migrations `0018_product_barcodes.sql` (generated) and `0019_product_barcodes_updated_at.sql` (trigger); Test: `tests/integration/schema.test.ts`.

**Interfaces:** Produces `productBarcodes` (`id, familyId, productId, code, createdBy, createdAt, updatedAt`), unique `(family_id, code)`, index `(family_id, product_id)`, composite FK `(family_id, product_id)` → `products` `ON DELETE CASCADE`, check `code ~ '^[0-9]{6,14}$'`.

- [ ] Step 1: schema tests — table listed; duplicate code in one family fails; same code in two families is allowed; letters rejected.
- [ ] Step 2: run — FAIL. Step 3: schema + `npm run db:generate -- --name=product_barcodes` + custom trigger migration; `npm run db:migrate`. Step 4: run — PASS. Step 5: commit.

### Task 2: Shared rules and the Open Food Facts parser

**Files:** Create `src/lib/barcode.ts`; Test `tests/unit/barcode.test.ts`.

**Interfaces:** Produces `barcodeSchema` (trim, digits 6–14), `isBarcode(value: string): boolean`, `parseOpenFoodFacts(body: unknown): string | null` — name from `product_name_ru`, else `product_name`, then `brands` (first brand) and `quantity` appended when not already in the name, whitespace collapsed, cut to 200; `null` when status is not 1 or no name.

- [ ] Step 1: tests — «4601234567890» ok, «46012 34567890» → rejected (spaces not removed: scanners never add them; manual input strips spaces before), letters and 15+ digits rejected; parser: Russian name preferred, «Молоко Простоквашино 2,5%» + brand «Простоквашино» not duplicated + quantity «930 мл» appended, `{status:0}` → null.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS. Step 5: commit.

### Task 3: Lookup service, Open Food Facts client, stock-in with barcode and price

**Files:** Create `src/server/integrations/open-food-facts.ts`, `src/server/services/barcodes.service.ts`; Modify `src/server/env.ts` (`OPEN_FOOD_FACTS_ENABLED: booleanFlag` default true), `src/server/services/inventory.service.ts` (`stockInSchema` + `stockIn`), `src/server/services/finance.service.ts` (extract `createExpenseInTransaction(tx, family, userId, input, idempotencyKey)` used by `createExpense`); Test `tests/integration/barcodes.test.ts`.

**Interfaces:**
- `lookupOpenFoodFacts(code: string, deps?: { fetch: typeof fetch; now?: () => number }): Promise<string | null>` (cache keyed by code; timeout via `AbortSignal.timeout(3000)`; any error → null + `log.warn` with status only); `resetOpenFoodFactsCache()` for tests.
- `lookupBarcode(db, userId, familyId, code, deps?): Promise<{ code: string; product: { id: string; name: string; unit: string | null } | null; suggestion: string | null }>`.
- `rememberBarcode(tx, { familyId, productId, code, userId }): Promise<void>` — upsert on `(family_id, code)` moving it to `productId`.
- `stockInSchema` gains `barcode: barcodeSchema.optional()`, `price: moneySchema.optional()`, `expenseCategoryId: uuidSchema.nullish()`; `stockIn` returns `{ productId, replayed, expenseId?: string }`.

- [ ] Step 1: tests — stock-in with `barcode` then `lookupBarcode` returns that product (no fetch call); saving the code for another product moves it; outsider lookup `NOT_FOUND`; unknown code with fake fetch returning a product → `suggestion`; fake fetch that never resolves → `suggestion: null` after timeout (use a short timeout via deps); disabled flag → no fetch; stock-in with `price: "189,90"`, category → one expense (amount 189.9, category, paidBy, comment = product name, date today in family TZ); replay same key → still one expense and one lot; stock-in without price → no expense.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS (+ existing `inventory-services` and `finance-notes-activity` integration tests). Step 5: commit.

### Task 4: API route, headers, self-hosted WebAssembly

**Files:** Create `src/app/api/v1/families/[familyId]/barcodes/[code]/route.ts`; Modify `src/server/api/rate-limit.ts` (`barcodeLookup: { bucket: "barcode", limit: 30, windowMs: 60_000 }`), `next.config.ts` (CSP, Permissions-Policy), `package.json` (`barcode-detector`, `"prebuild"` and `"predev"` running `node scripts/copy-zxing-wasm.mjs`), `.gitignore` (`/public/vendor/`), `tests/e2e/server-env.ts` (`OPEN_FOOD_FACTS_ENABLED: "false"`), `.env.production.example`; Create `scripts/copy-zxing-wasm.mjs` (copies `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm` to `public/vendor/zxing/`); Test: `tests/e2e/inventory.spec.ts` header check, `tests/unit/barcode.test.ts` route-independent parts only.

- [ ] Step 1: E2E test «security headers allow WebAssembly and the camera for this site only»: response of `/` has CSP containing `'wasm-unsafe-eval'` and not `'unsafe-eval'`, `Permissions-Policy` containing `camera=(self)` and `microphone=()`; `GET /vendor/zxing/zxing_reader.wasm` → 200 `application/wasm`.
- [ ] Step 2: FAIL. Step 3: implement (route: `requireAuth`, params `{ familyId: uuid, code: barcodeSchema }`, rate limit, `lookupBarcode`). Step 4: PASS. Step 5: commit.

### Task 5: Scanner sheet, stock-in form, inventory search

**Files:** Create `src/components/inventory/barcode-scanner.tsx` (`BarcodeScannerSheet({ open, onOpenChange, onDetected(code: string) })`), `src/lib/barcode-reader.ts` (browser: `createBarcodeReader(): Promise<{ detect(source: HTMLVideoElement): Promise<string | null> }>` via dynamic `import("barcode-detector/ponyfill")`, `prepareZXingModule` with `locateFile` → `/vendor/zxing/`, formats `ean_13, ean_8, upc_a, upc_e, itf`); Modify `src/app/(app)/inventory/inventory-shared.tsx` (scan button, barcode chip, «Цена», «Категория расхода», hint), `src/app/(app)/inventory/inventory-view.tsx` (scan icon in search), `messages/ru.json` (`Inventory.scanner.*`, `Inventory.stockIn.price*`); Test `tests/e2e/inventory.spec.ts`.

- [ ] Step 1: E2E — «Добавить в запасы» → «Сканировать» → camera unavailable message → «Ввести цифры вручную» «4601234567890» → name empty (Open Food Facts off) → type «Молоко», quantity 2, price «189,90», category «Продукты» (created first via API) → saved; «Финансы» shows 189,90 ₽ «Молоко»; again «Добавить в запасы» → manual same code → name «Молоко» filled; inventory search scan with the same code opens the product page. Letters typed manually → error text, nothing saved.
- [ ] Step 2: FAIL. Step 3: implement (camera via `getUserMedia({ video: { facingMode: "environment" } })`, detect loop with `requestAnimationFrame` throttled to ~8 fps, stop tracks on close; `navigator.vibrate?.(50)` on success). Step 4: PASS desktop + 320; screenshots light/dark by eye. Step 5: commit.

### Task 6: Docs, full checks, deploy

**Files:** `docs/DATABASE.md`, `docs/API.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `DESIGN.md`, `docs/DEVELOPMENT_PLAN.md`, `.superdesign/init/components.md`, `docs/DEPLOYMENT.md` (env flag).

- [ ] Step 1: docs. Step 2: lint, typecheck, prettier, unit, integration, all E2E. Step 3: commit, push `main`, CI, back up and deploy, check headers and `/vendor/zxing/zxing_reader.wasm` on the server.
