import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import { productBarcodes, products } from "@/server/db/schema";
import { getServerEnv } from "@/server/env";
import { lookupOpenFoodFacts, type OpenFoodFactsDeps } from "@/server/integrations/open-food-facts";

import { requireFamilyMembership } from "./families.service";

export type BarcodeLookupDto = {
  code: string;
  // The family's product for this code, if the family saved it before.
  product: { id: string; name: string; unit: string | null } | null;
  // Otherwise a name from Open Food Facts, if it knows the code.
  suggestion: string | null;
};

export async function lookupBarcode(
  db: DbExecutor,
  userId: string,
  familyId: string,
  code: string,
  deps: OpenFoodFactsDeps & { enabled?: boolean } = {},
): Promise<BarcodeLookupDto> {
  await requireFamilyMembership(db, userId, familyId);
  const [row] = await db
    .select({
      id: products.id,
      name: products.name,
      unit: sql<string | null>`coalesce(${products.stockUnit}, ${products.defaultUnit})`,
    })
    .from(productBarcodes)
    .innerJoin(
      products,
      and(eq(products.id, productBarcodes.productId), isNull(products.deletedAt)),
    )
    .where(and(eq(productBarcodes.familyId, familyId), eq(productBarcodes.code, code)))
    .limit(1);
  if (row) return { code, product: row, suggestion: null };

  const enabled = deps.enabled ?? getServerEnv().OPEN_FOOD_FACTS_ENABLED;
  const suggestion = enabled ? await lookupOpenFoodFacts(code, deps) : null;
  return { code, product: null, suggestion };
}

// Remembers which product a code belongs to; a code saved with another product
// moves to it.
export async function rememberBarcode(
  tx: DbExecutor,
  input: { familyId: string; productId: string; code: string; userId: string },
): Promise<void> {
  await tx
    .insert(productBarcodes)
    .values({
      familyId: input.familyId,
      productId: input.productId,
      code: input.code,
      createdBy: input.userId,
    })
    .onConflictDoUpdate({
      target: [productBarcodes.familyId, productBarcodes.code],
      set: { productId: input.productId },
    });
}
