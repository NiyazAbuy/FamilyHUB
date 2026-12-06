# Wishlists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A «Вишлист» section where every member keeps a wishlist the family can see, adults keep lists for children, wishes carry a photo, price, link and comment, and others reserve a wish («Я подарю») without the owner ever seeing it.

**Architecture:** Four new tables (lists, items, item images as `bytea`, reservations) behind a `wishlists` service that enforces the permission matrix; a separate image service decodes uploads with `sharp` into WebP full + thumb; JSON API routes plus raw-body image routes; a client section under «Ещё» with chips, a card grid, an item sheet and a form with a photo picker that downsizes on the phone.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Drizzle ORM + PostgreSQL 18, Zod, sharp 0.35, Tailwind 4 + project UI components, next-intl (`messages/ru.json`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-wishlists-design.md`

## Global Constraints

- Section name in the UI: «Вишлист» (owner decision). All user-facing copy only in `messages/ru.json` (namespace `Wishlist`, nav key `Nav.wishlist`).
- Family isolation: every service entry point calls `requireFamilyMembership`; foreign or guessed IDs → `NOT_FOUND`.
- The owner of a member list never receives reservation data: field omitted from the owner's DTO, never logged in activity, realtime payloads carry no content.
- Money: `numeric(12,2)`, family currency, `moneySchema` from `src/lib/finance.ts` (accepts «1 250,50»).
- Limits: title 1–200, comment ≤1000, URL ≤2000 (`http`/`https`), person name 1–60, upload body ≤5 MB, full image ≤1280 px, thumb ≤480 px, WebP, no metadata.
- Optimistic concurrency with `version` on lists and items; `CONFLICT` on mismatch.
- Light/Dark/System, usable at 320 px, 44 px targets; `docs/DESIGN.md` and `DESIGN.md` updated with the change.
- Activity actions added: `wishlist.created`, `wishlist.deleted`, `wish.created`, `wish.deleted`, `wish.received`. Never a reservation action.

## Review Focus

1. A 12–48 MP iPhone photo (HEIC in the gallery): the picker must still produce a small JPEG upload and a stored WebP — Task 6 resizes on the phone; Task 4 test feeds a 4000×3000 JPEG and expects ≤1280 px output.
2. A link typed without a scheme («ozon.ru/t/abc»): a person expects it to work — Task 2 normalizes to `https://…`; test pins it; `javascript:` and `ftp:` are rejected.
3. Two members press «Я подарю» at the same moment: one wins, the other gets `CONFLICT` and sees «Уже дарит …» — Task 3 test with `Promise.all`.
4. Long titles and names at 320 px: cards clamp to two lines, chips scroll, no horizontal page overflow — Task 6 E2E asserts `scrollWidth <= clientWidth`.
5. The photo upload fails after the wish was saved: the wish stays, the form keeps the picked photo and offers retry — Task 6 E2E aborts the image request with `page.route` and checks the error and that the wish exists.

---

### Task 1: Schema and migration

**Files:**
- Create: `src/server/db/schema/wishlists.ts`
- Modify: `src/server/db/schema/index.ts` (export)
- Create: `drizzle/migrations/0016_wishlists.sql` (generated), `drizzle/migrations/0017_wishlists_updated_at.sql` (custom, triggers on `wishlists`, `wishlist_items`)
- Test: `tests/integration/schema.test.ts` (extend)

**Interfaces:**
- Produces: tables `wishlists` (`id, familyId, ownerUserId|null, personName|null, createdBy, version, createdAt, updatedAt, deletedAt`), `wishlistItems` (`id, familyId, wishlistId, title, price: string|null, currency|null, url|null, comment|null, status: "ACTIVE"|"RECEIVED", receivedAt|null, createdBy, version, createdAt, updatedAt, deletedAt`), `wishlistItemImages` (`itemId PK, familyId, imageId, full: Buffer, thumb: Buffer, width, height, fullBytes, thumbBytes, createdBy, createdAt`), `wishlistReservations` (`itemId PK, familyId, userId, createdAt`); types `Wishlist`, `WishlistItem`.
- Constraints as in spec §7.1: one-of `owner_user_id`/`person_name`; unique active member list `(family_id, owner_user_id)`; unique active person list `(family_id, lower(person_name))`; composite FKs `(family_id, wishlist_id)`, `(family_id, item_id)` with `ON DELETE CASCADE` for images and reservations; checks for lengths, price ≥ 0, currency present when price present, status values, version > 0. `bytea` via `customType`.

- [ ] Step 1: Add schema tests: inserting a list with both owner and person name fails; two active lists for the same member fail; a second image row for one item fails; deleting an item row cascades its image and reservation.
- [ ] Step 2: Run `npx vitest run tests/integration/schema.test.ts` — FAIL (tables missing).
- [ ] Step 3: Write the schema; `npm run db:generate -- --name=wishlists`; `npx drizzle-kit generate --custom --name=wishlists_updated_at` and add the two triggers like `0009_calendar_updated_at.sql`.
- [ ] Step 4: `npm run db:migrate` (dev) and rerun the schema tests — PASS.
- [ ] Step 5: Commit.

### Task 2: Shared rules, realtime entities, activity actions

**Files:**
- Create: `src/lib/wishlist.ts`
- Modify: `src/lib/realtime.ts` (entities `wishlist`, `wishlist_item`), `src/lib/activity.ts` (actions above; section `wishlist` → entity types `wishlist`, `wish`), `messages/ru.json` (`Activity.actions.*`, `Activity.sections.wishlist`)
- Test: `tests/unit/wishlist.test.ts`

**Interfaces:**
- Produces: `WISH_TITLE_MAX = 200`, `WISH_COMMENT_MAX = 1000`, `WISH_URL_MAX = 2000`, `PERSON_NAME_MAX = 60`, `WISH_IMAGE_MAX_BYTES = 5 * 1024 * 1024`, `WISH_IMAGE_FULL_PX = 1280`, `WISH_IMAGE_THUMB_PX = 480`, `WISH_IMAGE_UPLOAD_PX = 1600`; `wishUrlSchema` (string → normalized `https://…` string), `wishFieldsSchema` (`title`, `price: moneySchema.nullable()`, `url: wishUrlSchema.nullable()`, `comment`); `createWishSchema`, `updateWishSchema` (+ `version`, optional fields, `status`), `personListSchema` (`personName`), `renameListSchema` (+ `version`); `urlHost(url: string): string` for display.

- [ ] Step 1: Tests: `wishUrlSchema.parse("ozon.ru/t/abc")` → `"https://ozon.ru/t/abc"`; keeps `http://`; rejects `javascript:alert(1)`, `ftp://x`, strings over 2000; `createWishSchema` accepts price «1 250,50» → `"1250.5"`, `null` price, rejects empty title and 201 chars; `urlHost("https://www.ozon.ru/x")` → `"ozon.ru"`.
- [ ] Step 2: Run `npx vitest run tests/unit/wishlist.test.ts` — FAIL.
- [ ] Step 3: Implement; normalization: trim, add `https://` when no `scheme:` prefix, then `new URL` must parse with protocol `http:`/`https:`.
- [ ] Step 4: Rerun — PASS; `npm run typecheck` (activity/realtime unions compile, `messages.test.ts` passes).
- [ ] Step 5: Commit.

### Task 3: Wishlists service (lists, wishes, reservations, permissions)

**Files:**
- Create: `src/server/services/wishlists.service.ts`
- Test: `tests/integration/wishlists.test.ts`

**Interfaces:**
- Consumes: Task 1 tables, Task 2 schemas, `requireFamilyMembership`, `listActiveMembers`, `notifyFamily`, `logActivity`.
- Produces (all throw `AppError`):
  - `getWishlists(db, userId, familyId): Promise<WishlistSummaryDto[]>` — `{ id: string|null, kind: "MEMBER"|"PERSON", userId?: string, name: string, photoUrl: string|null, mine: boolean, wishCount: number }`; members first (me first), then person lists by name; `id` null for a member with no list yet.
  - `openMemberWishlist(db, userId, familyId, memberUserId): Promise<{ id: string }>` — get-or-create (concurrency-safe).
  - `createPersonWishlist(db, userId, familyId, { personName })`, `renameWishlist(db, userId, wishlistId, { personName, version })`, `removeWishlist(db, userId, wishlistId)` — person lists only (`UNPROCESSABLE` `ONLY_PERSON_LISTS` otherwise); duplicate name → `CONFLICT`.
  - `getWishlist(db, userId, wishlistId): Promise<WishlistDto>` — `{ id, familyId, kind, name, canEdit, canReserve, version, items: WishDto[] }`; `WishDto` = `{ id, title, price: string|null, currency: string|null, url: string|null, comment: string|null, status, imageUrl: string|null, thumbUrl: string|null, imageWidth?, imageHeight?, version, createdAt, reservation?: { userId, name, mine } }` — `reservation` key absent when the viewer owns the member list.
  - `createWish(db, userId, wishlistId, input): Promise<{ id: string }>`, `changeWish(db, userId, wishId, input): Promise<{ version: number }>`, `removeWish(db, userId, wishId): Promise<void>` (soft delete + delete image row).
  - `reserveWish(db, userId, wishId): Promise<void>`, `releaseWish(db, userId, wishId): Promise<void>`.
  - `loadWishForMember(db, userId, wishId, lock?)` and `canEditWishlist(list, userId): boolean` exported for Task 4.
- Image URLs: `/api/v1/wishlist-items/{id}/image?size=thumb|full&v={imageId}`.

- [ ] Step 1: Integration tests (two members anna/bob + a third family for cross-family):
  - anna adds a wish to her list; bob sees it; bob reserves; `getWishlist` for anna has no `reservation` key on any item (also after bob releases and reserves again); bob sees `{ mine: true }`; a third member sees bob's name.
  - anna cannot reserve her own wish (`UNPROCESSABLE` `OWN_WISH`); bob cannot edit/delete anna's wish (`FORBIDDEN`); bob can edit a person list «Сын» and anna's reservation there is visible to bob.
  - concurrent `reserveWish` by bob and carol → exactly one succeeds, the other `CONFLICT`; reserving a `RECEIVED` wish → `UNPROCESSABLE` `NOT_ACTIVE`; reserving twice by the same member is a no-op.
  - stale `version` → `CONFLICT`; duplicate person name (case-insensitive) → `CONFLICT`.
  - outsider from another family: every function with anna's IDs → `NOT_FOUND`.
  - bob's `left_at` set (owner client): bob's list disappears from `getWishlists`, his reservation is absent for others and can be taken.
  - activity contains `wish.created` and never anything for reservations.
- [ ] Step 2: Run `npx vitest run tests/integration/wishlists.test.ts` — FAIL.
- [ ] Step 3: Implement following `notes.service.ts` patterns (transactions, `FOR UPDATE` on the item for reserve/edit, `notifyFamily` per change, reservation insert `ON CONFLICT DO NOTHING` then check holder). Currency = family `defaultCurrency` when a price is set.
- [ ] Step 4: Rerun — PASS.
- [ ] Step 5: Commit.

### Task 4: Image pipeline

**Files:**
- Modify: `package.json` (`sharp` `^0.35.5` as a dependency)
- Create: `src/server/services/wishlist-images.service.ts`
- Test: `tests/integration/wishlist-images.test.ts`, fixtures generated in the test with `sharp` (no binary files committed)

**Interfaces:**
- Consumes: `loadWishForMember`, `canEditWishlist` (Task 3).
- Produces:
  - `processWishImage(input: Buffer): Promise<{ full: Buffer; thumb: Buffer; width: number; height: number }>` — `sharp(input, { limitInputPixels: 40_000_000, failOn: "error" }).rotate()`; full `resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 })`; thumb same with 480 and quality 75; only `jpeg`, `png`, `webp` input formats (`metadata().format`), else `VALIDATION_ERROR` `UNSUPPORTED_IMAGE`; `sharp.concurrency(1)`, `sharp.cache(false)` once at module load.
  - `setWishImage(db, userId, wishId, body: Buffer): Promise<{ imageId: string }>` (upsert with new `imageId`), `removeWishImage(db, userId, wishId)`, `getWishImage(db, userId, wishId, size: "full"|"thumb"): Promise<{ bytes: Buffer; imageId: string }>`.

- [ ] Step 1: Tests: a 4000×3000 JPEG with EXIF GPS → stored full is WebP ≤1280 px wide, thumb ≤480, `metadata().exif` undefined; text bytes → `VALIDATION_ERROR`; an SVG → rejected; bob (non-owner) cannot set an image on anna's wish; outsider cannot read it (`NOT_FOUND`); `removeWish` deletes the image row; replacing changes `imageId`.
- [ ] Step 2: Run — FAIL.
- [ ] Step 3: `npm install sharp@^0.35.5`, implement.
- [ ] Step 4: Rerun — PASS.
- [ ] Step 5: Commit.

### Task 5: API routes

**Files:**
- Create: `src/app/api/v1/families/[familyId]/wishlists/route.ts` (GET, POST person list), `src/app/api/v1/families/[familyId]/wishlists/members/[userId]/route.ts` (POST open member list), `src/app/api/v1/wishlists/[wishlistId]/route.ts` (GET, PATCH, DELETE), `src/app/api/v1/wishlists/[wishlistId]/items/route.ts` (POST), `src/app/api/v1/wishlist-items/[itemId]/route.ts` (PATCH, DELETE), `src/app/api/v1/wishlist-items/[itemId]/reservation/route.ts` (PUT, DELETE), `src/app/api/v1/wishlist-items/[itemId]/image/route.ts` (GET, PUT, DELETE)
- Create: `src/lib/validation/binary.ts` — `readLimitedBody(request: Request, maxBytes: number, allowedTypes: readonly string[]): Promise<Buffer>`
- Modify: `src/server/api/rate-limit.ts` (`wishImageUpload: { bucket: "wish-image", limit: 60, windowMs: 10 * 60_000 }`)
- Test: `tests/unit/binary-body.test.ts`

**Interfaces:**
- Consumes: Task 3 and Task 4 functions; `withApiHandler`, `requireAuth`, `parseJsonBody`, `parseRouteParams`, `apiSuccess`.
- Produces: the endpoints of spec §7.3. Image GET returns `new Response(bytes, { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=31536000, immutable" } })`.

- [ ] Step 1: Unit tests for `readLimitedBody`: rejects missing/foreign content type (`VALIDATION_ERROR`), rejects `Content-Length` > max and a streamed body exceeding max without a length header (`VALIDATION_ERROR` with reason `IMAGE_TOO_LARGE`), returns the bytes otherwise.
- [ ] Step 2: Run — FAIL. Step 3: implement helper and routes. Step 4: PASS; `npm run typecheck`.
- [ ] Step 5: Commit.

### Task 6: «Вишлист» screens

**Files:**
- Modify: `src/components/app-shell/nav-items.ts` (`{ key: "wishlist", href: "/wishlists", icon: Gift }` first in `MORE_NAV`), `messages/ru.json` (`Nav.wishlist`, namespace `Wishlist`)
- Create: `src/app/(app)/wishlists/page.tsx` (opens own list → redirect to `/wishlists/{id}`), `src/app/(app)/wishlists/[wishlistId]/page.tsx`, `src/app/(app)/wishlists/wishlist-view.tsx` (chips, grid, «Получено», realtime), `src/app/(app)/wishlists/wish-card.tsx`, `src/app/(app)/wishlists/wish-sheet.tsx` (details + actions), `src/app/(app)/wishlists/wish-form.tsx` (fields + photo area), `src/app/(app)/wishlists/person-list-dialogs.tsx`, `src/lib/image-resize.ts` (browser: `downscaleImage(file: File, maxPx = 1600): Promise<Blob>` JPEG 0.85 via `createImageBitmap` + canvas, honoring orientation)
- Test: `tests/e2e/wishlist.spec.ts`, fixture `tests/e2e/fixtures/wish.jpg` (small JPEG generated once with sharp and committed, ≤30 KB)

**Interfaces:**
- Consumes: Task 5 endpoints and DTOs from Task 3.

- [ ] Step 1: E2E (desktop and mobile-320): anna opens «Ещё» → «Вишлист», adds «Наушники» with price «12 000», link «ozon.ru/t/abc» and the fixture photo; the card shows the photo (`img` naturalWidth > 0), «Наушники», «12 000 ₽»; the sheet shows «Где купить» with host «ozon.ru». bob opens anna's chip, presses «Я подарю», sees «Подарю я»; anna reloads — no reservation text anywhere on the page. anna creates «Список для ребёнка» «Сын», bob adds a wish there. anna marks a wish «Получено» → it moves under «Получено». Long title (200 chars) → no horizontal overflow. Image upload aborted via `page.route` → error text, wish present, retry succeeds.
- [ ] Step 2: Run `npx playwright test tests/e2e/wishlist.spec.ts` — FAIL.
- [ ] Step 3: Implement screens per spec §7.6 with existing components (`PageShell`, `Sheet`, `ConfirmDialog`, `EmptyState`, chips like `notes-view.tsx`, `UserAvatar`), `useFamilyEvents` refetch on `wishlist`/`wishlist_item`. Cards: `aspect-[4/5]` thumb `object-cover rounded-xl`, `line-clamp-2` title, price formatted with `useFormatter().number(…, { style: "currency", currency })`.
- [ ] Step 4: Rerun — PASS; screenshots light/dark at 320 px and desktop checked by eye, keyboard focus through chips, cards, sheet.
- [ ] Step 5: Commit.

### Task 7: Documentation, full checks, deploy

**Files:**
- Modify: `docs/DATABASE.md`, `docs/API.md`, `docs/ARCHITECTURE.md` §9.1, `docs/DESIGN.md` (routes, «Вишлист» section, permissions), `DESIGN.md` (wish card, photo area), `docs/DEVELOPMENT_PLAN.md` (Phase 13 «Вишлист»), `.superdesign/init/components.md`, `.superdesign/init/routes.md`

- [ ] Step 1: Update docs.
- [ ] Step 2: `npm run lint`, `npm run typecheck`, `npx prettier --check .`, `npx vitest run tests/unit`, `npx vitest run tests/integration`, `npx playwright test` — all pass.
- [ ] Step 3: Commit, push to `main`, wait for CI, back up and update the server to `sha-<commit>` (docs/DEPLOYMENT.md «Updating»), check `health?strict=1`.
