// Realtime event contract shared by the server and the browser. Events carry
// no private content: clients treat them as "refetch" signals and load data
// through the regular API, which applies all access checks.
export const REALTIME_ENTITIES = [
  "shopping_list",
  "shopping_item",
  "product",
  "product_category",
  "shopping_template",
  // `id` is the product whose stock changed.
  "inventory",
  "task",
  "event",
  "reminder",
  // Sent to the recipient only (`userId`).
  "notification",
  // Any finance change (expenses, categories, budgets); `id` is informational.
  "finance",
  "note",
  "activity",
  // A list was created, renamed or deleted.
  "wishlist",
  // A wish changed, including its photo or a reservation (no content).
  "wishlist_item",
] as const;
export type RealtimeEntity = (typeof REALTIME_ENTITIES)[number];

export type RealtimeOperation = "created" | "updated" | "deleted";

export type FamilyEvent = {
  familyId: string;
  entity: RealtimeEntity;
  id: string;
  op: RealtimeOperation;
  // For items: the list they belong to, so a list page can filter events.
  listId?: string;
  // Set for private records: only this user receives the event.
  userId?: string;
};

export const FAMILY_EVENT_NAME = "change";
