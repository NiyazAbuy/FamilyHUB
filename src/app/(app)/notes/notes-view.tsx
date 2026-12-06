"use client";

import { Lock, NotebookPen, Pin, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { SwipeRow } from "@/components/shared/swipe-row";
import { useToast } from "@/components/shared/undo-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/api/client";
import type { NoteSummaryDto } from "@/server/services/notes.service";

import { ErrorText } from "../shopping/shopping-shared";

import { NoteForm, useNoteError } from "./note-form";

type View = "all" | "family" | "private";
const VIEWS: View[] = ["all", "family", "private"];

export function NotesView({
  familyId,
  initial,
}: {
  familyId: string;
  initial: { notes: NoteSummaryDto[]; tags: string[] };
}) {
  const t = useTranslations("Notes");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const errorMessage = useNoteError();
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  // Swiped away, waiting for the «Отменить» toast to close.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const showToast = useToast();

  function deleteWithUndo(note: NoteSummaryDto) {
    const unhide = () =>
      setHidden((current) => new Set([...current].filter((id) => id !== note.id)));
    setHidden((current) => new Set([...current, note.id]));
    showToast({
      message: t("deleted", { title: note.title }),
      onUndo: unhide,
      onCommit: () => {
        void apiRequest(`/notes/${note.id}`, { method: "DELETE", keepalive: true })
          .catch((err: unknown) => setError(errorMessage(err)))
          .finally(() => {
            unhide();
            void refresh();
          });
      },
    });
  }

  const refresh = useCallback(async () => {
    const params = new URLSearchParams({ view });
    if (query.trim()) params.set("query", query.trim());
    if (tag) params.set("tag", tag);
    try {
      setData(
        await apiRequest<{ notes: NoteSummaryDto[]; tags: string[] }>(
          `/families/${familyId}/notes?${params}`,
        ),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [familyId, view, query, tag, errorMessage]);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch when the filters change
  }, [view, query, tag]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "note") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  const filtered = view !== "all" || query.trim() !== "" || tag !== null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t("viewsLabel")} className="flex gap-1">
          {VIEWS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                view === value
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`views.${value}`)}
            </button>
          ))}
        </div>
        <Button
          className="h-11 gap-2 px-4"
          onClick={() => {
            setFormKey((key) => key + 1);
            setFormOpen(true);
          }}
        >
          <Plus aria-hidden />
          {t("newNote")}
        </Button>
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
          onChange={(e) => setQuery(e.target.value)}
          className="h-11 pl-9 text-base md:text-sm"
        />
      </div>

      {data.tags.length > 0 && (
        <div
          role="group"
          aria-label={t("tagsLabel")}
          className="-mx-1 scrollbar-none overflow-x-auto"
        >
          <div className="flex min-w-max gap-1.5 px-1">
            {[null, ...data.tags].map((value) => (
              <button
                key={value ?? "all"}
                type="button"
                aria-pressed={tag === value}
                onClick={() => setTag(value)}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-full border px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  tag === value
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {value === null ? t("allTags") : `#${value}`}
              </button>
            ))}
          </div>
        </div>
      )}

      <ErrorText message={error} />

      {data.notes.length === 0 ? (
        filtered ? (
          <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
        ) : (
          <EmptyState
            icon={NotebookPen}
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        )
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.notes
            .filter((note) => !hidden.has(note.id))
            .map((note) => (
              <li key={note.id}>
                <SwipeRow
                  label={tCommon("delete")}
                  disabled={!note.mine && note.visibility === "PRIVATE"}
                  onDelete={() => deleteWithUndo(note)}
                  className="h-full rounded-xl"
                >
                  <Link
                    href={`/notes/${note.id}`}
                    className="flex h-full flex-col gap-2 rounded-xl border bg-card p-4 outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 font-semibold break-words">{note.title}</span>
                      {note.isPinned && (
                        <Pin aria-label={t("pinned")} className="size-4 shrink-0 text-primary" />
                      )}
                      {note.visibility === "PRIVATE" && (
                        <Lock
                          aria-label={t("private")}
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      )}
                    </span>
                    {note.excerpt && (
                      <span className="line-clamp-3 text-sm break-words whitespace-pre-line text-muted-foreground">
                        {note.excerpt}
                      </span>
                    )}
                    <span className="mt-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {note.tags.map((value) => (
                        <span key={value} className="rounded-full bg-muted px-2 py-0.5">
                          #{value}
                        </span>
                      ))}
                      <span>
                        {t("updated", {
                          date: format.dateTime(new Date(note.updatedAt), {
                            day: "numeric",
                            month: "short",
                          }),
                        })}
                      </span>
                    </span>
                  </Link>
                </SwipeRow>
              </li>
            ))}
        </ul>
      )}

      <Sheet
        open={formOpen}
        onOpenChange={setFormOpen}
        title={t("form.createTitle")}
        closeLabel={tCommon("close")}
      >
        <NoteForm
          key={formKey}
          initial={{ title: "", content: "", tags: [], visibility: "FAMILY", isPinned: false }}
          canChangeVisibility
          submitLabel={t("form.submitCreate")}
          onSubmit={async (draft) => {
            try {
              const created = await apiRequest<{ id: string }>(`/families/${familyId}/notes`, {
                method: "POST",
                body: draft,
              });
              setFormOpen(false);
              router.push(`/notes/${created.id}`);
              return null;
            } catch (err) {
              return errorMessage(err);
            }
          }}
        />
      </Sheet>
    </>
  );
}
