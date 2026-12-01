// Shared by the server and the browser (no server-only imports here).

export const INVENTORY_OPERATION_TYPES = ["STOCK_IN", "CONSUME", "ADJUST", "WRITE_OFF"] as const;
export type InventoryOperationType = (typeof INVENTORY_OPERATION_TYPES)[number];

export const INVENTORY_MOVEMENT_TYPES = ["IN", "OUT", "ADJUSTMENT", "EXPIRED"] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

// Lots expiring within this many days count as "expiring soon".
export const EXPIRING_SOON_DAYS = 7;

export type ExpiryState = "EXPIRED" | "SOON" | "OK" | "NONE";

// Calendar date (YYYY-MM-DD) of `now` in the given IANA time zone.
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function expiryState(expiresOn: string | null, today: string): ExpiryState {
  if (!expiresOn) return "NONE";
  if (expiresOn < today) return "EXPIRED";
  if (expiresOn <= addDays(today, EXPIRING_SOON_DAYS)) return "SOON";
  return "OK";
}

// Exact decimal arithmetic on quantity strings with at most 3 decimals:
// values are scaled to integer thousandths (BigInt), never floats.
const SCALE = 1000n;

export function toThousandths(value: string): bigint {
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = value.replace("-", "").split(".");
  const scaled = BigInt(whole) * SCALE + BigInt(fraction.padEnd(3, "0").slice(0, 3));
  return negative ? -scaled : scaled;
}

export function fromThousandths(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / SCALE;
  const fraction = (absolute % SCALE).toString().padStart(3, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

export function addQuantities(...values: string[]): string {
  return fromThousandths(values.reduce((sum, value) => sum + toThousandths(value), 0n));
}

export function subtractQuantities(a: string, b: string): string {
  return fromThousandths(toThousandths(a) - toThousandths(b));
}

export function compareQuantities(a: string, b: string): number {
  const diff = toThousandths(a) - toThousandths(b);
  return diff === 0n ? 0 : diff > 0n ? 1 : -1;
}
