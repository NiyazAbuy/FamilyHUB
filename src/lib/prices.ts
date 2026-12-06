// Shared by the server and the browser (no server-only imports here).
// Exact price arithmetic: money in kopecks, quantities in thousandths (BigInt).

import { fromCents, toCents } from "./finance";
import { toThousandths } from "./inventory";

// Rounds a / b half up for non-negative values.
function divideRounded(a: bigint, b: bigint): bigint {
  return (a * 2n + b) / (2n * b);
}

// The price of one unit from a line total: «199,90 за 2 шт» → "99.95".
export function unitPrice(total: string, quantity: string): string {
  return fromCents(divideRounded(toCents(total) * 1000n, toThousandths(quantity)));
}

// What a line will cost at a remembered unit price: 90 × 3 → "270".
export function lineEstimate(unit: string, quantity: string): string {
  return fromCents(divideRounded(toCents(unit) * toThousandths(quantity), 1000n));
}
