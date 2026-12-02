"use client";

import { Archive, ChevronRight, ListPlus, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState, type FormEvent } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import type { ShoppingListSummaryDto } from "@/server/services/shopping.service";

import { ErrorText, useErrorMessage } from "./shopping-shared";

export function ShoppingListsView({
  familyId,
  initialLists,
  initialArchived,
}: {
  familyId: string;
  initialLists: ShoppingListSummaryDto[];
  initialArchived: ShoppingListSummaryDto[];
}) {
  const t = useTranslations("Shopping.lists");
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [lists, setLists] = useState(initialLists);
  const [archived, setArchived] = useState(initialArchived);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [active, old] = await Promise.all([
        apiRequest<ShoppingListSummaryDto[]>(`/families/${familyId}/shopping-lists?status=ACTIVE`),
        apiRequest<ShoppingListSummaryDto[]>(
          `/families/${familyId}/shopping-lists?status=ARCHIVED`,
        ),
      ]);
      setLists(active);
      setArchived(old);
      setError(null);
    } catch (err) {
      // The last known lists stay on screen; the next signal or reconnect retries.
      setError(errorMessage(errorCodeOf(err), null));
    }
  }, [familyId, errorMessage]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "shopping_list" || event.entity === "shopping_item") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  async function createList(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setError(t("titleRequired"));
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await apiRequest(`/families/${familyId}/shopping-lists`, {
        method: "POST",
        body: { title: title.trim() },
      });
      setTitle("");
      await refresh();
      // On an empty «Покупки» the page switches to the new list.
      router.refresh();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <form onSubmit={createList} noValidate className="flex flex-col gap-2">
        <Label htmlFor="new-list-title">{t("newListLabel")}</Label>
        <div className="flex gap-2">
          <Input
            id="new-list-title"
            value={title}
            maxLength={100}
            placeholder={t("newListPlaceholder")}
            onChange={(event) => setTitle(event.target.value)}
            aria-invalid={error ? true : undefined}
            className="h-11 flex-1"
          />
          <Button type="submit" className="h-11 gap-2 px-4" disabled={creating}>
            <ListPlus aria-hidden />
            {creating ? t("creating") : t("create")}
          </Button>
        </div>
        <ErrorText message={error} />
      </form>

      <section aria-labelledby="active-lists-title" className="flex flex-col gap-3">
        <h2 id="active-lists-title" className="text-lg font-semibold">
          {t("activeTitle")}
        </h2>
        {lists.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {lists.map((list) => (
              <ListCard key={list.id} list={list} />
            ))}
          </ul>
        )}
      </section>

      <details className="group rounded-xl border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl px-4 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Archive aria-hidden className="size-4 text-muted-foreground" />
          <span className="flex-1">
            {t("archivedTitle")} ({archived.length})
          </span>
          <ChevronRight
            aria-hidden
            className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
          />
        </summary>
        <div className="border-t p-3">
          {archived.length === 0 ? (
            <p className="px-1 text-sm text-muted-foreground">{t("archivedEmpty")}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {archived.map((list) => (
                <ListCard key={list.id} list={list} />
              ))}
            </ul>
          )}
        </div>
      </details>
    </>
  );
}

function ListCard({ list }: { list: ShoppingListSummaryDto }) {
  const t = useTranslations("Shopping.lists");
  return (
    <li>
      <Link
        href={`/shopping/${list.id}`}
        className="flex min-h-16 items-center gap-3 rounded-xl border bg-card p-4 transition-colors outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-semibold">{list.title}</span>
          <span className="text-sm text-muted-foreground">
            {t("toBuy", { count: list.activeCount })}
            {list.purchasedCount > 0 && ` · ${t("purchased", { count: list.purchasedCount })}`}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
