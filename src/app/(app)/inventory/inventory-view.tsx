"use client";

import {
  CalendarClock,
  ChevronRight,
  Package,
  Plus,
  ScanBarcode,
  Search,
  ShoppingCart,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { BarcodeScannerSheet } from "@/components/inventory/barcode-scanner";
import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import { compareQuantities, subtractQuantities } from "@/lib/inventory";
import type { BarcodeLookupDto } from "@/server/services/barcodes.service";
import type { StockItemDto } from "@/server/services/inventory.service";

import { ErrorText, useErrorMessage, useQuantityFormatter } from "../shopping/shopping-shared";

import { ExpiryBadge, LowStockBadge, StockInSheet } from "./inventory-shared";
import { ToShoppingSheet } from "./to-shopping-sheet";

export function suggestedRestock(item: { balance: string; minimumQuantity: string | null }) {
  if (!item.minimumQuantity) return "1";
  const missing = subtractQuantities(item.minimumQuantity, item.balance);
  return compareQuantities(missing, "0") > 0 ? missing : "1";
}

export function InventoryView({
  familyId,
  initialStock,
}: {
  familyId: string;
  initialStock: StockItemDto[];
}) {
  const t = useTranslations("Inventory");
  const errorMessage = useErrorMessage();
  const formatQuantity = useQuantityFormatter();
  const router = useRouter();

  const [stock, setStock] = useState(initialStock);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stockInOpen, setStockInOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  // An unknown code from the search scanner opens «Добавить в запасы» with it.
  const [scanned, setScanned] = useState<BarcodeLookupDto | null>(null);
  const [restocking, setRestocking] = useState<StockItemDto | null>(null);

  const refresh = useCallback(
    async (search = query) => {
      try {
        const suffix = search.trim() ? `?query=${encodeURIComponent(search.trim())}` : "";
        setStock(await apiRequest<StockItemDto[]>(`/families/${familyId}/inventory${suffix}`));
        setError(null);
      } catch (err) {
        setError(errorMessage(errorCodeOf(err), null));
      }
    },
    [familyId, query, errorMessage],
  );

  // A known product opens its page (for «Использовать»); an unknown one opens
  // «Добавить в запасы» with the code and the suggested name.
  async function findScanned(code: string) {
    setScannerOpen(false);
    try {
      const found = await apiRequest<BarcodeLookupDto>(`/families/${familyId}/barcodes/${code}`);
      if (found.product) {
        router.push(`/inventory/${found.product.id}`);
        return;
      }
      setNotice(t("scanNotFound"));
      setScanned(found);
      setStockInOpen(true);
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), null));
    }
  }

  // Search as the user types, with a short delay.
  useEffect(() => {
    const timer = setTimeout(() => void refresh(query), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the query changes
  }, [query]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "inventory" || event.entity === "product") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 gap-2 px-4" onClick={() => setStockInOpen(true)}>
          <Plus aria-hidden />
          {t("addStock")}
        </Button>
        <Link
          href="/inventory/expiring"
          className={buttonVariants({ variant: "outline", className: "h-11 gap-2 px-4" })}
        >
          <CalendarClock aria-hidden />
          {t("expiringLink")}
        </Link>
      </div>

      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-11 pr-12 pl-9 text-base md:text-sm"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("scanSearch")}
          onClick={() => setScannerOpen(true)}
          className="absolute top-0 right-0"
        >
          <ScanBarcode aria-hidden />
        </Button>
      </div>

      <ErrorText message={error} />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      {stock.length === 0 ? (
        query.trim() ? (
          <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
        ) : (
          <EmptyState icon={Package} title={t("emptyTitle")} description={t("emptyDescription")} />
        )
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {stock.map((item) => (
            <li key={item.productId} className="flex items-center gap-1 pr-1">
              <Link
                href={`/inventory/${item.productId}`}
                className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-2 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-medium break-words">{item.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {item.lowStock && <LowStockBadge />}
                    <ExpiryBadge state={item.expiry} date={item.nearestExpiry} />
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {compareQuantities(item.balance, "0") > 0
                    ? formatQuantity(item.balance, item.unit)
                    : t("outOfStock")}
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
              {item.lowStock && (
                <Button
                  variant="ghost"
                  className="h-11 shrink-0 gap-1.5 px-2.5"
                  aria-label={`${t("toShopping")}: ${item.name}`}
                  onClick={() => setRestocking(item)}
                >
                  <ShoppingCart aria-hidden />
                  <span className="hidden sm:inline">{t("toShopping")}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <BarcodeScannerSheet
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={(code) => void findScanned(code)}
      />

      <StockInSheet
        key={scanned?.code ?? "manual"}
        open={stockInOpen}
        onOpenChange={(open) => {
          setStockInOpen(open);
          if (!open) setScanned(null);
        }}
        familyId={familyId}
        scanned={scanned ?? undefined}
        onDone={(productId) => {
          setNotice(t("stockIn.done"));
          router.push(`/inventory/${productId}`);
        }}
      />

      {restocking && (
        <ToShoppingSheet
          key={restocking.productId}
          open
          onOpenChange={(open) => !open && setRestocking(null)}
          familyId={familyId}
          product={{
            id: restocking.productId,
            name: restocking.name,
            unit: restocking.unit,
            suggestedQuantity: suggestedRestock(restocking),
          }}
          onDone={setNotice}
        />
      )}
    </>
  );
}
