import "server-only";

import { parseOpenFoodFacts } from "@/lib/barcode";
import { getLogger } from "@/server/logger";

// Product names for barcodes from the open database Open Food Facts. Only the
// barcode digits leave the server; the client identifies itself generically.
const ENDPOINT = "https://world.openfoodfacts.org/api/v2/product";
const FIELDS = "product_name,product_name_ru,brands,quantity";
const USER_AGENT = "FamilyHub/1.0 (self-hosted)";
const TIMEOUT_MS = 3000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 500;

export type OpenFoodFactsDeps = { fetch?: typeof fetch; timeoutMs?: number };

const cache = new Map<string, { name: string | null; expiresAt: number }>();

export function resetOpenFoodFactsCache() {
  cache.clear();
}

// A suggested name, or null when the product is unknown, the service is slow
// or down: the user then types the name.
export async function lookupOpenFoodFacts(
  code: string,
  deps: OpenFoodFactsDeps = {},
): Promise<string | null> {
  const now = Date.now();
  const cached = cache.get(code);
  if (cached && cached.expiresAt > now) return cached.name;

  let name: string | null = null;
  try {
    const response = await (deps.fetch ?? fetch)(`${ENDPOINT}/${code}.json?fields=${FIELDS}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS),
    });
    // 404 is the usual answer for an unknown product.
    if (response.ok || response.status === 404) {
      name = parseOpenFoodFacts(await response.json());
    } else {
      getLogger().warn({ status: response.status }, "open food facts lookup failed");
      return null;
    }
  } catch (error) {
    getLogger().warn(
      { reason: error instanceof Error ? error.name : "unknown" },
      "open food facts lookup failed",
    );
    // Failures are not cached: the next scan tries again.
    return null;
  }

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(code, { name, expiresAt: now + CACHE_TTL_MS });
  return name;
}
