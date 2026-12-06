import "server-only";

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";

import { lineEstimate, unitPrice } from "@/lib/prices";
import { normalizeName, type UnitCode } from "@/lib/shopping";
import type { DbExecutor } from "@/server/db/client";
import { purchaseRecords } from "@/server/db/schema";

export type PriceMemory = Map<string, { unitPrice: string; unit: UnitCode | null }>;

// The last unit price paid for each name (case, spaces and «ё» ignored).
export async function loadPriceMemory(db: DbExecutor, familyId: string): Promise<PriceMemory> {
  const rows = await db
    .select({
      name: purchaseRecords.name,
      total: purchaseRecords.totalPrice,
      quantity: purchaseRecords.quantity,
      unit: purchaseRecords.unit,
    })
    .from(purchaseRecords)
    .where(
      and(
        eq(purchaseRecords.familyId, familyId),
        isNull(purchaseRecords.cancelledAt),
        isNotNull(purchaseRecords.totalPrice),
      ),
    )
    .orderBy(desc(purchaseRecords.purchasedAt))
    .limit(1000);
  const memory: PriceMemory = new Map();
  for (const row of rows) {
    const key = normalizeName(row.name);
    if (memory.has(key) || !row.total || !row.quantity) continue;
    memory.set(key, {
      unitPrice: unitPrice(row.total, row.quantity),
      unit: row.unit as UnitCode | null,
    });
  }
  return memory;
}

// What an item will cost at the remembered price (same unit; no unit = pieces).
export function estimateFor(
  memory: PriceMemory,
  item: { name: string; quantity: string; unit: string | null },
): string | null {
  const known = memory.get(normalizeName(item.name));
  if (!known || (known.unit ?? "pcs") !== (item.unit ?? "pcs")) return null;
  return lineEstimate(known.unitPrice, item.quantity);
}
