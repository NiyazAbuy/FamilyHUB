# Wishlists — design

Status: approved by the owner (2026-12-06); the section is named «Вишлист».
Source: owner idea 11 from the 2026-12 improvement review, refined in conversation.

## 1. Intent

Each family member keeps a wishlist the whole family can see, so relatives know what to give and two people do not buy the same gift. A wish has a photo, a link to where to buy it, and a price. Children (and other relatives) who have no account get lists that the adults keep for them.

Reference for structure (not for visual style): ohmywishes.com — a grid of cards with a large photo, the name and the price below; opening a card shows the big photo, description, price and «Где купить». Visual style stays Family Hub's (`DESIGN.md`, `globals.css`).

## 2. Decisions made with the owner

- Every member has their own wishlist, visible to all members of the family.
- A wish can have a photo, a link, and a price.
- Lists for children without an account: yes.
- Photos are stored in PostgreSQL (option A), not as files on disk and not as links to shop images.

## 3. Proposals stated to the owner and not objected to

- A wish: photo, name (required), price, link «Где купить», comment (size, colour).
- One photo per wish.
- «Я подарю»: any other member can reserve a wish. Other members see the reservation, so nobody buys the same thing twice. **The owner of the list never sees reservations** on their own list — the surprise is kept.
- In a list kept for someone without an account (a child), reservations are visible to everyone: that person does not use the app.
- The section is «Вишлист» (owner decision; not «Желания») under «Ещё»; chips switch between people; cards two per row on phones, more on wider screens.
- Photos are re-encoded before storage, which removes hidden metadata such as GPS location.

## 4. Goals, non-goals, anti-goals

Goals:
- Add, edit, and delete wishes with a photo in two or three taps from the phone, including a screenshot from a shop.
- See any family member's wishes and reserve one.
- Keep lists for children; any adult can edit them.

Non-goals (first release):
- Sharing a list outside the family (public link for grandparents without the app).
- Fetching photo, title, or price from a shop link.
- Secret gift-idea lists hidden from a person (idea «Идеи подарков») — may be added later inside the same lists.
- Several lists per person (e.g. «Новый год», «День рождения»).
- Linking a child's list to an account when the child joins later.
- Notifications (Telegram, push, in-app) about wishes and reservations.
- Search in wishlists; wishes in the global quick add «＋».

Anti-goals (a failure even if everything else works):
- The owner learns who reserved their wish, or that a wish is reserved — through the UI, the API, the activity history, notifications, or realtime payloads.
- Photos visible to anyone outside the family, or served without a session.
- The server's disk fills up: photos must stay small.

## 5. Constraints

- Server: 1 vCPU, 1 GB RAM, 10 GB disk with about 2.7 GB free; `web` container limit 320 MB. Daily `pg_dump` backups are kept 14 days, so every stored photo is copied into every backup.
- Family-owned records are isolated by `family_id`; every request verifies membership (CLAUDE.md §5–6).
- UI copy only through `messages/ru.json`; Light, Dark, System themes; usable at 320 px; 44 px touch targets.
- Money in `NUMERIC`; the family currency (`families.default_currency`), no conversion.
- Activity history is append-only and must not contain reservations.
- CSP `img-src 'self' data: blob:` — photos are served from our own origin.

## 6. Approaches considered (photo storage)

| | Approach | Trade-offs |
|---|---|---|
| **A (chosen)** | Photos as `bytea` in PostgreSQL | Backed up and restored with everything else; access checks are the same as for any family data; no new volume. Every backup copies all photos again: about 25 MB per backup for 150 wishes, about 350 MB over 14 days. |
| B | Files on a Docker volume | Smaller backups if copied incrementally, but needs a second backup and restore procedure and orphan cleanup on a 1 GB server. Can be adopted later without data loss. |
| C | Links to images in shops | Dropped: images disappear, shops block hotlinking, and every view tells the shop the viewer's address. |

## 7. Design

### 7.1 Data model (one migration)

`wishlists`
- `id uuid PK`, `family_id uuid FK families`, `UNIQUE (family_id, id)` for composite FKs.
- `owner_user_id uuid NULL` — FK `users`; set for a member's own list. `family_members` has only a partial (active) unique index, so membership is verified by the service, not by a composite FK.
- `person_name text NULL` (1–60) — set for a list kept for someone without an account.
- `CHECK ((owner_user_id IS NULL) <> (person_name IS NULL))`.
- `created_by`, `version`, timestamps, `deleted_at`.
- Unique active `(family_id, owner_user_id)` where `owner_user_id IS NOT NULL AND deleted_at IS NULL`; unique active `(family_id, lower(person_name))` for person lists.
- A member's list is created on first use (first wish added or first time it is opened), inside a transaction that tolerates a concurrent insert (`ON CONFLICT DO NOTHING`, then select).

`wishlist_items`
- `id`, `family_id`, `wishlist_id` (composite FK), `title text NOT NULL` (1–200), `price numeric(12,2) NULL CHECK (price >= 0)`, `currency char(3) NULL` (family currency at the time the price is set; required when `price` is set), `url text NULL` (≤2000, `http`/`https` only), `comment text NULL` (≤1000).
- `status text CHECK IN ('ACTIVE','RECEIVED')`, `received_at`.
- `created_by`, `version` (optimistic concurrency), timestamps, `deleted_at`.
- Index `(wishlist_id, status, created_at DESC)` where `deleted_at IS NULL`.

`wishlist_item_images` (one per item)
- `item_id uuid PK` — composite FK to `wishlist_items`, `ON DELETE CASCADE`; `family_id`.
- `image_id uuid NOT NULL` — regenerated on every replacement; part of the image URL for caching.
- `full bytea NOT NULL` (WebP, longest side ≤ 1280 px), `thumb bytea NOT NULL` (WebP, longest side ≤ 480 px), `width`, `height`, `full_bytes`, `thumb_bytes` (integers), `created_by`, `created_at`.
- Kept in its own table so list queries never read image bytes.

`wishlist_reservations`
- `item_id uuid PK` — composite FK to `wishlist_items`, `ON DELETE CASCADE`; `family_id`; `user_id` (the member who will give it); `created_at`.
- Separate from the item so that owner-facing queries cannot select it by accident; the service joins it only for non-owners.

A soft-deleted item keeps its row for history; its image row is deleted in the same transaction (photos are not «important records» and must not grow backups). Deleting a person list soft-deletes its items and deletes their images.

### 7.2 Permissions

| Action | Own list (member) | Another member's list | Person list (child) |
|---|---|---|---|
| View wishes | yes | yes | yes |
| See reservations | **never** | yes (who and that) | yes |
| Add / edit / delete wish, photo, mark «Получено» | yes | no | any member |
| Reserve / cancel own reservation | no | yes | yes |
| Cancel someone else's reservation | — | no | no, unless that member left the family |
| Rename / delete the list | — | — | any member |

- Only `ACTIVE` wishes can be reserved; wishes are shown newest first.
- Lists of members who left the family are hidden; their reservations are treated as absent.
- All checks are in the service layer; the API never returns reservation fields to the owner of a member list (the field is omitted, not `null`, in the owner's DTO).
- A user who belongs to two families has a separate list in each.

### 7.3 API (JSON unless noted; CSRF origin check and session as everywhere)

- `GET /api/v1/families/{familyId}/wishlists` — people with lists: active members (with avatar) and person lists, with wish counts.
- `POST /api/v1/families/{familyId}/wishlists` — create a person list `{ personName }`.
- `PATCH|DELETE /api/v1/wishlists/{wishlistId}` — rename (`version`) or delete a person list.
- `GET /api/v1/wishlists/{wishlistId}/items?status=ACTIVE|RECEIVED` — wishes with `imageUrl`/`thumbUrl` and, for non-owners, `reservation: { userId, name, mine }`.
- `POST /api/v1/wishlists/{wishlistId}/items` — create.
- `PATCH|DELETE /api/v1/wishlist-items/{itemId}` — edit (`version`), mark received/active, delete.
- `PUT /api/v1/wishlist-items/{itemId}/image` — raw body `image/jpeg|png|webp`, ≤ 5 MB (checked by `Content-Length` and while reading); `DELETE` removes it.
- `GET /api/v1/wishlist-items/{itemId}/image?size=thumb|full&v={imageId}` — session and membership checked; `Cache-Control: private, max-age=31536000, immutable`; `Content-Type: image/webp`.
- `PUT|DELETE /api/v1/wishlist-items/{itemId}/reservation` — reserve / cancel (idempotent: reserving twice by the same member is a no-op; reserved by someone else → `409 CONFLICT`).
- Rate limit on image uploads per user (e.g. 60 per 10 minutes).

### 7.4 Photo pipeline

1. The phone picks a photo (camera or gallery; `accept="image/jpeg,image/png,image/webp"` so iOS converts HEIC to JPEG).
2. The browser scales it down to a longest side of 1600 px and encodes JPEG (canvas), so uploads stay small on mobile networks.
3. The server decodes with `sharp` (explicit dependency, same major as Next.js uses; `limitInputPixels` ~40 MP, concurrency 1, cache off for memory), auto-rotates by EXIF, writes WebP full (≤1280 px, quality ~80) and thumb (≤480 px), drops all metadata, and stores both in one transaction with a new `image_id`. Anything `sharp` cannot decode is rejected with `VALIDATION_ERROR`; SVG and GIF are not accepted.
4. Cards load the thumb; the detail sheet loads the full photo. Plain `<img>` (not `next/image`: the image endpoint needs the session cookie), with `width`/`height` to avoid layout shift and `loading="lazy"`.

Expected size: ~100–150 KB full + ~20–30 KB thumb per wish.

### 7.5 Realtime and history

- New realtime entities `wishlist` and `wishlist_item` (invalidation signals only, no content). A reservation change emits `wishlist_item` `updated`; the owner's client refetches and sees no difference.
- Activity history logs wish created / deleted / received and person list created / deleted. **Reservations are never logged.**

### 7.6 Screens

- Navigation: «Вишлист» (icon `Gift`) in `MORE_NAV`, so it appears in «Ещё» on phones and in the desktop sidebar.
- `/wishlists` opens the current user's list; `/wishlists/[wishlistId]` shows any list.
- Top: chips — «Мои» first, then other members (avatar + name), then person lists; «⋯» menu: «Список для ребёнка» (create), and for a person list «Переименовать», «Удалить».
- Body: «＋ Добавить» (own list or person list); grid of cards — photo (thumb, 4:5, `object-cover`, rounded like other cards; a neutral placeholder with an icon when there is no photo), name (two lines max), price. Non-owners see a badge on reserved cards: «Подарю я» or «Подарит Анна».
- Received wishes collapse into «Получено» below, like purchased items in shopping.
- Tapping a card opens a sheet: full photo, name, price, comment, «Где купить ↗» (opens the link in a new tab, `rel="noopener noreferrer"`), then actions:
  - owner / person list: «Изменить», «Получено» (or «Вернуть в желания»), «Удалить» (confirm);
  - other members: «Я подарю» / «Не буду дарить» (own reservation); «Уже дарит Анна» when someone else reserved it.
- Add / edit form (sheet): photo area («Добавить фото» → camera or gallery; preview; «Заменить», «Убрать»), «Название», «Цена» (numeric keyboard, family currency), «Ссылка», «Комментарий». Saving creates or updates the wish, then uploads the photo; if the upload fails, the wish is kept, the form stays open with an error and a retry, and nothing typed is lost.
- Empty states: own list «Добавьте, что хотели бы получить в подарок»; someone else's list «Здесь пока пусто».
- All states: loading, empty, error, disabled while saving, success via inline `aria-live` text.
- Names are shown as labels without verbs or declension where possible («Подарит: Анна»), as elsewhere in the app.

### 7.7 Tests

- Unit: price and URL validation; image size limits; permission matrix helper.
- Integration: owner never receives reservation data (list, item, after reserve/cancel); non-owners see it; cannot reserve own wish; second reserver gets `409`; person list editable by any member, member list only by owner; cross-family access to lists, items, and images denied (guessed UUIDs); member who left — list hidden, reservation released; image upload rejects non-images and oversize bodies, stores WebP without metadata; deleting a wish deletes its image.
- E2E (desktop and 320 px): add a wish with a photo (fixture image), see it in the grid, open the sheet, follow the link exists; second member reserves it and sees «Подарю я»; owner sees no reservation; person list for a child; received wish moves to «Получено».

### 7.8 Documentation to update

`docs/DATABASE.md` (new tables), `docs/API.md` (endpoints), `docs/ARCHITECTURE.md` §9.1 (photos in PostgreSQL, sharp, sizes, backup impact), `docs/DESIGN.md` (routes, «Вишлист» screen, permissions), `DESIGN.md` (wish card, photo area components), `docs/DEVELOPMENT_PLAN.md` (new phase entry), `.superdesign/init/` (new components and route).

## 8. Left to the builder

- Exact Tailwind classes, icons, and copy wording within `messages/ru.json` conventions.
- Whether the member list row is created when first opened or when the first wish is added (either is fine; idempotent).
- Card aspect ratio and grid breakpoints within `DESIGN.md`.
- WebP quality and exact pixel limits within the sizes above.
