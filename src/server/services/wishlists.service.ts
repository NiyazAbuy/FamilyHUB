import "server-only";

import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { fromCents, toCents } from "@/lib/finance";
import type {
  createWishSchema,
  personListSchema,
  renameListSchema,
  updateWishSchema,
} from "@/lib/wishlist";
import type { Database, DbExecutor } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import {
  familyMembers,
  users,
  wishlistItemImages,
  wishlistItems,
  wishlistReservations,
  wishlists,
  type Family,
  type Wishlist,
  type WishlistItem,
  type WishStatus,
} from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import { isActiveMember, listActiveMembers } from "@/server/repositories/families.repository";

import { requireFamilyMembership } from "./families.service";

// Wishlists (docs/superpowers/specs/2026-12-06-wishlists-design.md).
// The owner of a member's list never learns about reservations on it: the
// owner's DTOs omit them, history never records them, and realtime events
// carry no content.

export type WishlistKind = "MEMBER" | "PERSON";

export type WishlistSummaryDto = {
  // Null for a member who has not opened their list yet.
  id: string | null;
  kind: WishlistKind;
  userId?: string;
  name: string;
  photoUrl: string | null;
  mine: boolean;
  wishCount: number;
};

export type WishReservationDto = { userId: string; name: string; mine: boolean };

export type WishDto = {
  id: string;
  title: string;
  price: string | null;
  currency: string | null;
  url: string | null;
  comment: string | null;
  status: WishStatus;
  imageUrl: string | null;
  thumbUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  version: number;
  createdAt: string;
  // Absent for the owner of a member's list; null when nobody reserved it.
  reservation?: WishReservationDto | null;
};

export type WishlistDto = {
  id: string;
  familyId: string;
  kind: WishlistKind;
  userId?: string;
  name: string;
  canEdit: boolean;
  canReserve: boolean;
  version: number;
  items: WishDto[];
};

type NameParts = { firstName: string | null; lastName: string | null; username: string | null };

function displayName(row: NameParts): string {
  return [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "";
}

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

const notFound = () => new AppError("NOT_FOUND", "Wishlist not found");

export function wishImageUrl(itemId: string, imageId: string, size: "thumb" | "full"): string {
  return `/api/v1/wishlist-items/${itemId}/image?size=${size}&v=${imageId}`;
}

// A list for someone without an account is kept by every member; a member's
// own list only by that member.
export function canEditWishlist(list: Wishlist, userId: string): boolean {
  return list.personName !== null || list.ownerUserId === userId;
}

function isOwnList(list: Wishlist, userId: string): boolean {
  return list.ownerUserId === userId;
}

async function loadListForMember(
  db: DbExecutor,
  userId: string,
  wishlistId: string,
): Promise<{ list: Wishlist; family: Family }> {
  const [list] = await db
    .select()
    .from(wishlists)
    .where(and(eq(wishlists.id, wishlistId), isNull(wishlists.deletedAt)))
    .limit(1);
  if (!list) throw notFound();
  const family = await requireFamilyMembership(db, userId, list.familyId);
  // The list of a member who left the family is hidden.
  if (
    list.ownerUserId &&
    !(await isActiveMember(db, { familyId: list.familyId, userId: list.ownerUserId }))
  ) {
    throw notFound();
  }
  return { list, family };
}

export async function loadWishForMember(
  db: DbExecutor,
  userId: string,
  wishId: string,
  lock = false,
): Promise<{ item: WishlistItem; list: Wishlist; family: Family }> {
  const query = db
    .select()
    .from(wishlistItems)
    .where(and(eq(wishlistItems.id, wishId), isNull(wishlistItems.deletedAt)))
    .limit(1);
  const [item] = lock ? await query.for("update") : await query;
  if (!item) throw new AppError("NOT_FOUND", "Wish not found");
  const { list, family } = await loadListForMember(db, userId, item.wishlistId);
  return { item, list, family };
}

async function notifyWish(
  db: DbExecutor,
  item: WishlistItem,
  op: "created" | "updated" | "deleted",
) {
  await notifyFamily(db, {
    familyId: item.familyId,
    entity: "wishlist_item",
    id: item.id,
    op,
    listId: item.wishlistId,
  });
}

async function notifyList(db: DbExecutor, list: Wishlist, op: "created" | "updated" | "deleted") {
  await notifyFamily(db, { familyId: list.familyId, entity: "wishlist", id: list.id, op });
}

// The reservation of an item, if its holder is still in the family.
async function activeReservations(db: DbExecutor, familyId: string, itemIds: string[]) {
  if (itemIds.length === 0) return new Map<string, { userId: string; name: string }>();
  const rows = await db
    .select({
      itemId: wishlistReservations.itemId,
      userId: wishlistReservations.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(wishlistReservations)
    .innerJoin(users, eq(users.id, wishlistReservations.userId))
    .innerJoin(
      familyMembers,
      and(
        eq(familyMembers.userId, wishlistReservations.userId),
        eq(familyMembers.familyId, familyId),
        isNull(familyMembers.leftAt),
      ),
    )
    .where(inArray(wishlistReservations.itemId, itemIds));
  return new Map(rows.map((row) => [row.itemId, { userId: row.userId, name: displayName(row) }]));
}

// ---------------------------------------------------------------- queries

export async function getWishlists(
  db: DbExecutor,
  userId: string,
  familyId: string,
): Promise<WishlistSummaryDto[]> {
  await requireFamilyMembership(db, userId, familyId);
  const members = await listActiveMembers(db, familyId);
  const lists = await db
    .select()
    .from(wishlists)
    .where(and(eq(wishlists.familyId, familyId), isNull(wishlists.deletedAt)));
  const counts = await db
    .select({ wishlistId: wishlistItems.wishlistId, total: count() })
    .from(wishlistItems)
    .where(
      and(
        eq(wishlistItems.familyId, familyId),
        isNull(wishlistItems.deletedAt),
        eq(wishlistItems.status, "ACTIVE"),
      ),
    )
    .groupBy(wishlistItems.wishlistId);
  const countOf = (id: string | undefined) =>
    (id && counts.find((row) => row.wishlistId === id)?.total) || 0;

  const memberRows = members.map((member): WishlistSummaryDto => {
    const list = lists.find((candidate) => candidate.ownerUserId === member.userId);
    return {
      id: list?.id ?? null,
      kind: "MEMBER",
      userId: member.userId,
      name: displayName(member),
      photoUrl: member.photoUrl,
      mine: member.userId === userId,
      wishCount: countOf(list?.id),
    };
  });
  const personRows = lists
    .filter((list) => list.personName !== null)
    .sort((a, b) => (a.personName ?? "").localeCompare(b.personName ?? "", "ru"))
    .map((list): WishlistSummaryDto => ({
      id: list.id,
      kind: "PERSON",
      name: list.personName ?? "",
      photoUrl: null,
      mine: false,
      wishCount: countOf(list.id),
    }));
  return [
    ...memberRows.filter((row) => row.mine),
    ...memberRows.filter((row) => !row.mine),
    ...personRows,
  ];
}

export async function getWishlist(
  db: DbExecutor,
  userId: string,
  wishlistId: string,
): Promise<WishlistDto> {
  const { list } = await loadListForMember(db, userId, wishlistId);
  const own = isOwnList(list, userId);

  let name = list.personName ?? "";
  if (list.ownerUserId) {
    const [owner] = await db.select().from(users).where(eq(users.id, list.ownerUserId)).limit(1);
    name = owner ? displayName(owner) : "";
  }

  const rows = await db
    .select({
      item: wishlistItems,
      imageId: wishlistItemImages.imageId,
      width: wishlistItemImages.width,
      height: wishlistItemImages.height,
    })
    .from(wishlistItems)
    .leftJoin(wishlistItemImages, eq(wishlistItemImages.itemId, wishlistItems.id))
    .where(and(eq(wishlistItems.wishlistId, list.id), isNull(wishlistItems.deletedAt)))
    .orderBy(desc(wishlistItems.createdAt))
    .limit(500);

  const reservations = own
    ? new Map<string, { userId: string; name: string }>()
    : await activeReservations(
        db,
        list.familyId,
        rows.map((row) => row.item.id),
      );

  return {
    id: list.id,
    familyId: list.familyId,
    kind: list.ownerUserId ? "MEMBER" : "PERSON",
    ...(list.ownerUserId ? { userId: list.ownerUserId } : {}),
    name,
    canEdit: canEditWishlist(list, userId),
    canReserve: !own,
    version: list.version,
    items: rows.map(({ item, imageId, width, height }) => {
      const wish: WishDto = {
        id: item.id,
        title: item.title,
        // NUMERIC "12000.00" → "12000", exactly (no floats).
        price: item.price === null ? null : fromCents(toCents(item.price)),
        currency: item.currency,
        url: item.url,
        comment: item.comment,
        status: item.status,
        imageUrl: imageId ? wishImageUrl(item.id, imageId, "full") : null,
        thumbUrl: imageId ? wishImageUrl(item.id, imageId, "thumb") : null,
        imageWidth: width,
        imageHeight: height,
        version: item.version,
        createdAt: item.createdAt.toISOString(),
      };
      if (!own) {
        const holder = reservations.get(item.id);
        wish.reservation = holder ? { ...holder, mine: holder.userId === userId } : null;
      }
      return wish;
    }),
  };
}

// ---------------------------------------------------------------- lists

// Get-or-create: a member's list exists once someone opens it.
export async function openMemberWishlist(
  db: Database,
  userId: string,
  familyId: string,
  memberUserId: string,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    if (!(await isActiveMember(tx, { familyId, userId: memberUserId }))) throw notFound();
    const [created] = await tx
      .insert(wishlists)
      .values({ familyId, ownerUserId: memberUserId, createdBy: userId })
      .onConflictDoNothing()
      .returning();
    if (created) {
      await notifyList(tx, created, "created");
      return { id: created.id };
    }
    const [existing] = await tx
      .select({ id: wishlists.id })
      .from(wishlists)
      .where(
        and(
          eq(wishlists.familyId, familyId),
          eq(wishlists.ownerUserId, memberUserId),
          isNull(wishlists.deletedAt),
        ),
      )
      .limit(1);
    if (!existing) throw new Error("Member wishlist missing after conflict");
    return existing;
  });
}

const duplicateName = () =>
  new AppError("CONFLICT", "A list with this name already exists", {
    details: [{ reason: "DUPLICATE_NAME" }],
  });

export async function createPersonWishlist(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof personListSchema>,
): Promise<{ id: string }> {
  try {
    return await db.transaction(async (tx) => {
      await requireFamilyMembership(tx, userId, familyId);
      const [list] = await tx
        .insert(wishlists)
        .values({ familyId, personName: input.personName, createdBy: userId })
        .returning();
      if (!list) throw new Error("Wishlist insert returned no row");
      await logActivity(tx, {
        familyId,
        userId,
        action: "wishlist.created",
        entityId: list.id,
        metadata: { title: input.personName },
      });
      await notifyList(tx, list, "created");
      return { id: list.id };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

async function loadPersonListForChange(tx: DbExecutor, userId: string, wishlistId: string) {
  const { list } = await loadListForMember(tx, userId, wishlistId);
  if (list.personName === null) throw unprocessable("ONLY_PERSON_LISTS");
  return list;
}

export async function renameWishlist(
  db: Database,
  userId: string,
  wishlistId: string,
  input: z.infer<typeof renameListSchema>,
): Promise<{ version: number }> {
  try {
    return await db.transaction(async (tx) => {
      const list = await loadPersonListForChange(tx, userId, wishlistId);
      const [updated] = await tx
        .update(wishlists)
        .set({ personName: input.personName, version: sql`${wishlists.version} + 1` })
        .where(and(eq(wishlists.id, list.id), eq(wishlists.version, input.version)))
        .returning();
      if (!updated) throw new AppError("CONFLICT", "Wishlist was changed by someone else");
      await notifyList(tx, updated, "updated");
      return { version: updated.version };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

export async function removeWishlist(db: Database, userId: string, wishlistId: string) {
  await db.transaction(async (tx) => {
    const list = await loadPersonListForChange(tx, userId, wishlistId);
    const now = new Date();
    await tx.update(wishlists).set({ deletedAt: now }).where(eq(wishlists.id, list.id));
    const removed = await tx
      .update(wishlistItems)
      .set({ deletedAt: now })
      .where(and(eq(wishlistItems.wishlistId, list.id), isNull(wishlistItems.deletedAt)))
      .returning({ id: wishlistItems.id });
    // Photos are not kept for deleted wishes: they would only grow backups.
    if (removed.length > 0) {
      await tx.delete(wishlistItemImages).where(
        inArray(
          wishlistItemImages.itemId,
          removed.map((row) => row.id),
        ),
      );
    }
    await logActivity(tx, {
      familyId: list.familyId,
      userId,
      action: "wishlist.deleted",
      entityId: list.id,
      metadata: { title: list.personName ?? "" },
    });
    await notifyList(tx, list, "deleted");
  });
}

// ---------------------------------------------------------------- wishes

export async function createWish(
  db: Database,
  userId: string,
  wishlistId: string,
  input: z.infer<typeof createWishSchema>,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const { list, family } = await loadListForMember(tx, userId, wishlistId);
    if (!canEditWishlist(list, userId)) throw new AppError("FORBIDDEN", "Not your wishlist");
    const [item] = await tx
      .insert(wishlistItems)
      .values({
        familyId: list.familyId,
        wishlistId: list.id,
        title: input.title,
        price: input.price,
        currency: input.price === null ? null : family.defaultCurrency,
        url: input.url,
        comment: input.comment,
        createdBy: userId,
      })
      .returning();
    if (!item) throw new Error("Wish insert returned no row");
    await logActivity(tx, {
      familyId: list.familyId,
      userId,
      action: "wish.created",
      entityId: item.id,
      metadata: { title: item.title },
    });
    await notifyWish(tx, item, "created");
    return { id: item.id };
  });
}

export async function changeWish(
  db: Database,
  userId: string,
  wishId: string,
  input: z.infer<typeof updateWishSchema>,
): Promise<{ version: number }> {
  return db.transaction(async (tx) => {
    const { item, list, family } = await loadWishForMember(tx, userId, wishId, true);
    if (!canEditWishlist(list, userId)) throw new AppError("FORBIDDEN", "Not your wishlist");
    const { version, status, price, ...fields } = input;
    const received = status === "RECEIVED" && item.status !== "RECEIVED";
    const [updated] = await tx
      .update(wishlistItems)
      .set({
        ...fields,
        ...(price !== undefined
          ? { price, currency: price === null ? null : family.defaultCurrency }
          : {}),
        ...(status !== undefined && status !== item.status
          ? { status, receivedAt: status === "RECEIVED" ? new Date() : null }
          : {}),
        version: sql`${wishlistItems.version} + 1`,
      })
      .where(and(eq(wishlistItems.id, item.id), eq(wishlistItems.version, version)))
      .returning();
    if (!updated) throw new AppError("CONFLICT", "Wish was changed by someone else");
    if (received) {
      await logActivity(tx, {
        familyId: item.familyId,
        userId,
        action: "wish.received",
        entityId: item.id,
        metadata: { title: updated.title },
      });
    }
    await notifyWish(tx, updated, "updated");
    return { version: updated.version };
  });
}

export async function removeWish(db: Database, userId: string, wishId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { item, list } = await loadWishForMember(tx, userId, wishId, true);
    if (!canEditWishlist(list, userId)) throw new AppError("FORBIDDEN", "Not your wishlist");
    await tx
      .update(wishlistItems)
      .set({ deletedAt: new Date() })
      .where(eq(wishlistItems.id, item.id));
    await tx.delete(wishlistItemImages).where(eq(wishlistItemImages.itemId, item.id));
    await logActivity(tx, {
      familyId: item.familyId,
      userId,
      action: "wish.deleted",
      entityId: item.id,
      metadata: { title: item.title },
    });
    await notifyWish(tx, item, "deleted");
  });
}

// ---------------------------------------------------------------- reservations

// The item row is locked, so two members reserving at once are serialized:
// the second one finds the first reservation.
export async function reserveWish(db: Database, userId: string, wishId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { item, list } = await loadWishForMember(tx, userId, wishId, true);
    if (isOwnList(list, userId)) throw unprocessable("OWN_WISH");
    if (item.status !== "ACTIVE") throw unprocessable("NOT_ACTIVE");
    const [existing] = await tx
      .select()
      .from(wishlistReservations)
      .where(eq(wishlistReservations.itemId, item.id))
      .limit(1);
    if (existing) {
      if (existing.userId === userId) return;
      if (await isActiveMember(tx, { familyId: item.familyId, userId: existing.userId })) {
        throw new AppError("CONFLICT", "Someone else will give this wish", {
          details: [{ reason: "ALREADY_RESERVED" }],
        });
      }
      // The holder left the family: the reservation no longer counts.
      await tx.delete(wishlistReservations).where(eq(wishlistReservations.itemId, item.id));
    }
    await tx
      .insert(wishlistReservations)
      .values({ itemId: item.id, familyId: item.familyId, userId });
    await notifyWish(tx, item, "updated");
  });
}

export async function releaseWish(db: Database, userId: string, wishId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { item, list } = await loadWishForMember(tx, userId, wishId, true);
    // Checked before looking at reservations, so the owner learns nothing.
    if (isOwnList(list, userId)) throw unprocessable("OWN_WISH");
    const [existing] = await tx
      .select()
      .from(wishlistReservations)
      .where(eq(wishlistReservations.itemId, item.id))
      .limit(1);
    if (!existing) return;
    if (
      existing.userId !== userId &&
      (await isActiveMember(tx, { familyId: item.familyId, userId: existing.userId }))
    ) {
      throw new AppError("FORBIDDEN", "Only the member who reserved it can cancel");
    }
    await tx.delete(wishlistReservations).where(eq(wishlistReservations.itemId, item.id));
    await notifyWish(tx, item, "updated");
  });
}
