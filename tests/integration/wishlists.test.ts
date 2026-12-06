import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { activityLogs } from "@/server/db/schema";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import {
  changeWish,
  createPersonWishlist,
  createWish,
  getWishlist,
  getWishlists,
  openMemberWishlist,
  releaseWish,
  removeWish,
  removeWishlist,
  renameWishlist,
  reserveWish,
} from "@/server/services/wishlists.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db, owner } = setupTestDatabase();

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
}

async function join(familyId: string, inviterId: string, name: string) {
  const invite = await createFamilyInvitation(db, inviterId, familyId, { expiresInHours: 72 });
  const user = await createTestUser(db, name);
  await acceptFamilyInvitation(db, user.id, invite.token);
  return user;
}

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const bob = await join(family.id, anna.id, "bob");
  const carol = await join(family.id, anna.id, "carol");
  const outsider = await createTestUser(db, "outsider");
  await createFamily(db, outsider.id, {
    name: "Чужие",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const annaList = await openMemberWishlist(db, anna.id, family.id, anna.id);
  const headphones = await createWish(db, anna.id, annaList.id, {
    title: "Наушники",
    price: "12000",
    url: "https://ozon.ru/t/abc",
    comment: null,
  });
  return { anna, bob, carol, outsider, family, annaList, headphones };
}

describe("wishlists: reservations", () => {
  it("never show the owner who reserved their wish", async () => {
    const { anna, bob, carol, annaList, headphones } = await setup();

    await reserveWish(db, bob.id, headphones.id);

    const ownView = await getWishlist(db, anna.id, annaList.id);
    expect(ownView.items).toHaveLength(1);
    expect("reservation" in ownView.items[0]!).toBe(false);
    expect(ownView.canReserve).toBe(false);

    const bobView = await getWishlist(db, bob.id, annaList.id);
    expect(bobView.items[0]!.reservation).toEqual({ userId: bob.id, name: "bob", mine: true });
    const carolView = await getWishlist(db, carol.id, annaList.id);
    expect(carolView.items[0]!.reservation).toEqual({ userId: bob.id, name: "bob", mine: false });

    await releaseWish(db, bob.id, headphones.id);
    expect((await getWishlist(db, bob.id, annaList.id)).items[0]!.reservation).toBeNull();
    expect("reservation" in (await getWishlist(db, anna.id, annaList.id)).items[0]!).toBe(false);
  });

  it("refuse reserving one's own wish", async () => {
    const { anna, headphones } = await setup();
    await expectAppError(reserveWish(db, anna.id, headphones.id), "UNPROCESSABLE", "OWN_WISH");
  });

  it("give a wish to one member when two reserve at once", async () => {
    const { bob, carol, headphones } = await setup();

    const results = await Promise.allSettled([
      reserveWish(db, bob.id, headphones.id),
      reserveWish(db, carol.id, headphones.id),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ code: "CONFLICT" });
  });

  it("treat a repeated reservation by the same member as done", async () => {
    const { bob, headphones } = await setup();
    await reserveWish(db, bob.id, headphones.id);
    await expect(reserveWish(db, bob.id, headphones.id)).resolves.toBeUndefined();
  });

  it("let only the holder cancel a reservation", async () => {
    const { bob, carol, annaList, headphones } = await setup();
    await reserveWish(db, bob.id, headphones.id);

    await expectAppError(releaseWish(db, carol.id, headphones.id), "FORBIDDEN");
    expect((await getWishlist(db, carol.id, annaList.id)).items[0]!.reservation).toMatchObject({
      userId: bob.id,
    });
  });

  it("refuse reserving a received wish", async () => {
    const { anna, bob, annaList, headphones } = await setup();
    const [wish] = (await getWishlist(db, anna.id, annaList.id)).items;
    await changeWish(db, anna.id, headphones.id, { version: wish!.version, status: "RECEIVED" });

    await expectAppError(reserveWish(db, bob.id, headphones.id), "UNPROCESSABLE", "NOT_ACTIVE");
  });
});

describe("wishlists: who may change what", () => {
  it("let only the owner change a member's wishes", async () => {
    const { bob, annaList, headphones } = await setup();

    await expectAppError(
      createWish(db, bob.id, annaList.id, { title: "Шарф", price: null, url: null, comment: null }),
      "FORBIDDEN",
    );
    await expectAppError(
      changeWish(db, bob.id, headphones.id, { version: 1, title: "x" }),
      "FORBIDDEN",
    );
    await expectAppError(removeWish(db, bob.id, headphones.id), "FORBIDDEN");
  });

  it("let any member keep a list for a child and see its reservations", async () => {
    const { anna, bob, carol, family } = await setup();
    const son = await createPersonWishlist(db, anna.id, family.id, { personName: "Сын" });
    const ball = await createWish(db, bob.id, son.id, {
      title: "Мяч",
      price: null,
      url: null,
      comment: "Футбольный, размер 4",
    });
    await changeWish(db, anna.id, ball.id, { version: 1, title: "Мяч футбольный" });
    await reserveWish(db, anna.id, ball.id);

    const bobView = await getWishlist(db, bob.id, son.id);
    expect(bobView).toMatchObject({ kind: "PERSON", name: "Сын", canEdit: true, canReserve: true });
    expect(bobView.items[0]).toMatchObject({
      title: "Мяч футбольный",
      comment: "Футбольный, размер 4",
      reservation: { userId: anna.id, name: "anna", mine: false },
    });

    const renamed = await renameWishlist(db, carol.id, son.id, { personName: "Миша", version: 1 });
    expect(renamed.version).toBe(2);
    await removeWishlist(db, carol.id, son.id);
    await expectAppError(getWishlist(db, anna.id, son.id), "NOT_FOUND");
  });

  it("keep a member's own list from being renamed or deleted", async () => {
    const { anna, annaList } = await setup();
    await expectAppError(
      renameWishlist(db, anna.id, annaList.id, { personName: "Я", version: 1 }),
      "UNPROCESSABLE",
      "ONLY_PERSON_LISTS",
    );
    await expectAppError(
      removeWishlist(db, anna.id, annaList.id),
      "UNPROCESSABLE",
      "ONLY_PERSON_LISTS",
    );
  });

  it("report stale edits and duplicate list names as conflicts", async () => {
    const { anna, family, headphones } = await setup();
    await changeWish(db, anna.id, headphones.id, { version: 1, price: "11500" });
    await expectAppError(
      changeWish(db, anna.id, headphones.id, { version: 1, title: "x" }),
      "CONFLICT",
    );

    await createPersonWishlist(db, anna.id, family.id, { personName: "Сын" });
    await expectAppError(
      createPersonWishlist(db, anna.id, family.id, { personName: "сын" }),
      "CONFLICT",
    );
  });
});

describe("wishlists: listing", () => {
  it("list members first, the viewer on top, then lists for others", async () => {
    const { anna, bob, carol, family } = await setup();
    await createPersonWishlist(db, bob.id, family.id, { personName: "Сын" });

    const lists = await getWishlists(db, bob.id, family.id);
    expect(lists.map((list) => [list.kind, list.name, list.mine])).toEqual([
      ["MEMBER", "bob", true],
      ["MEMBER", "anna", false],
      ["MEMBER", "carol", false],
      ["PERSON", "Сын", false],
    ]);
    expect(lists[1]).toMatchObject({ userId: anna.id, wishCount: 1 });
    // A member who has not opened their list yet has none.
    expect(lists.find((list) => list.userId === carol.id)?.id).toBeNull();
  });

  it("show a wish with its price in the family currency and its link", async () => {
    const { bob, annaList } = await setup();
    const [wish] = (await getWishlist(db, bob.id, annaList.id)).items;
    expect(wish).toMatchObject({
      title: "Наушники",
      price: "12000",
      currency: "RUB",
      url: "https://ozon.ru/t/abc",
      status: "ACTIVE",
      imageUrl: null,
      thumbUrl: null,
    });
  });

  it("open the same member list on repeated and concurrent calls", async () => {
    const { bob, carol, family } = await setup();
    const [first, second] = await Promise.all([
      openMemberWishlist(db, bob.id, family.id, carol.id),
      openMemberWishlist(db, carol.id, family.id, carol.id),
    ]);
    expect(first.id).toBe(second.id);
  });
});

describe("wishlists: isolation", () => {
  it("hide lists and wishes from other families", async () => {
    const { anna, outsider, family, annaList, headphones } = await setup();

    await expectAppError(getWishlists(db, outsider.id, family.id), "NOT_FOUND");
    await expectAppError(getWishlist(db, outsider.id, annaList.id), "NOT_FOUND");
    await expectAppError(openMemberWishlist(db, outsider.id, family.id, anna.id), "NOT_FOUND");
    await expectAppError(
      createWish(db, outsider.id, annaList.id, {
        title: "x",
        price: null,
        url: null,
        comment: null,
      }),
      "NOT_FOUND",
    );
    await expectAppError(
      changeWish(db, outsider.id, headphones.id, { version: 1, title: "x" }),
      "NOT_FOUND",
    );
    await expectAppError(reserveWish(db, outsider.id, headphones.id), "NOT_FOUND");
    await expectAppError(releaseWish(db, outsider.id, headphones.id), "NOT_FOUND");
    await expectAppError(removeWish(db, outsider.id, headphones.id), "NOT_FOUND");
    // A list can only be opened for a member of the family.
    await expectAppError(openMemberWishlist(db, anna.id, family.id, outsider.id), "NOT_FOUND");
  });

  it("hide the list of a member who left and free their reservations", async () => {
    const { anna, bob, carol, family, annaList, headphones } = await setup();
    const bobList = await openMemberWishlist(db, bob.id, family.id, bob.id);
    await reserveWish(db, bob.id, headphones.id);

    await owner`UPDATE family_members SET left_at = now() WHERE user_id = ${bob.id}`;

    const lists = await getWishlists(db, anna.id, family.id);
    expect(lists.some((list) => list.userId === bob.id)).toBe(false);
    await expectAppError(getWishlist(db, anna.id, bobList.id), "NOT_FOUND");
    expect((await getWishlist(db, carol.id, annaList.id)).items[0]!.reservation).toBeNull();
    await reserveWish(db, carol.id, headphones.id);
    expect((await getWishlist(db, carol.id, annaList.id)).items[0]!.reservation).toMatchObject({
      mine: true,
    });
  });
});

describe("wishlists: history", () => {
  it("record wishes but never reservations", async () => {
    const { anna, bob, headphones } = await setup();
    await reserveWish(db, bob.id, headphones.id);
    await releaseWish(db, bob.id, headphones.id);
    await changeWish(db, anna.id, headphones.id, { version: 1, status: "RECEIVED" });

    const rows = await db.select().from(activityLogs).orderBy(activityLogs.id);
    const actions = rows.map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining(["wish.created", "wish.received"]));
    expect(actions.filter((action) => action.startsWith("wish"))).toEqual([
      "wish.created",
      "wish.received",
    ]);
  });
});
