// Shared by the server and the browser (no server-only imports here).

// Every action recorded in the family history. The UI shows them through
// `Activity.actions.<action>` messages; metadata carries the record title.
export const ACTIVITY_ACTIONS = [
  "family.member_joined",
  "shopping_list.created",
  "shopping_list.archived",
  "shopping_item.purchased",
  "inventory.stocked",
  "inventory.consumed",
  "inventory.written_off",
  "task.created",
  "task.assigned",
  "task.completed",
  "task.deleted",
  "event.created",
  "event.updated",
  "event.deleted",
  "expense.created",
  "expense.updated",
  "expense.deleted",
  "budget.updated",
  "note.created",
  "note.updated",
  "note.deleted",
  // Reservations («Я подарю») are never recorded: the owner must not learn of them.
  "wishlist.created",
  "wishlist.deleted",
  "wish.created",
  "wish.deleted",
  "wish.received",
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

// Sections used to filter the history.
export const ACTIVITY_SECTIONS = [
  "family",
  "shopping",
  "inventory",
  "tasks",
  "calendar",
  "finance",
  "notes",
  "wishlist",
] as const;
export type ActivitySection = (typeof ACTIVITY_SECTIONS)[number];

export const SECTION_ENTITY_TYPES: Record<ActivitySection, string[]> = {
  family: ["family"],
  shopping: ["shopping_list", "shopping_item"],
  inventory: ["inventory"],
  tasks: ["task"],
  calendar: ["event"],
  finance: ["expense", "budget"],
  notes: ["note"],
  wishlist: ["wishlist", "wish"],
};

export function entityTypeOf(action: ActivityAction): string {
  return action.split(".")[0] ?? "";
}
