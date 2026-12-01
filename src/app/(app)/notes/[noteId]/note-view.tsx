"use client";

import { Lock, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import type { NoteDto } from "@/server/services/notes.service";

import { ErrorText } from "../../shopping/shopping-shared";
import { NoteForm, useNoteError, type NoteDraft } from "../note-form";

export function NoteView({ initialNote }: { initialNote: NoteDto }) {
  const t = useTranslations("Notes");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const errorMessage = useNoteError();
  const router = useRouter();
  const [note, setNote] = useState(initialNote);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setNote(await apiRequest<NoteDto>(`/notes/${note.id}`));
    } catch (err) {
      if (errorCodeOf(err) === "NOT_FOUND") {
        router.replace("/notes");
        return;
      }
      setError(errorMessage(err));
    }
  }, [note.id, router, errorMessage]);

  useFamilyEvents(note.familyId, {
    onChange: (event) => {
      // Do not replace the text while the user is editing it.
      if (event.entity === "note" && event.id === note.id && !editing) void refresh();
    },
    onReconnect: () => {
      if (!editing) void refresh();
    },
  });

  async function save(patch: Partial<NoteDraft>): Promise<string | null> {
    try {
      await apiRequest(`/notes/${note.id}`, {
        method: "PATCH",
        body: { version: note.version, ...patch },
      });
      await refresh();
      return null;
    } catch (err) {
      if (errorCodeOf(err) === "CONFLICT") await refresh();
      return errorMessage(err);
    }
  }

  if (editing) {
    return (
      <NoteForm
        initial={note}
        canChangeVisibility={note.mine}
        submitLabel={t("form.submitEdit")}
        onCancel={() => setEditing(false)}
        onSubmit={async (draft) => {
          const failure = await save(draft);
          if (!failure) setEditing(false);
          return failure;
        }}
      />
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {note.isPinned && (
            <span className="inline-flex items-center gap-1 text-primary">
              <Pin aria-hidden className="size-3.5" />
              {t("pinned")}
            </span>
          )}
          {note.visibility === "PRIVATE" && (
            <span className="inline-flex items-center gap-1">
              <Lock aria-hidden className="size-3.5" />
              {t("private")}
            </span>
          )}
          <span>
            {t("updated", {
              date: format.dateTime(new Date(note.updatedAt), {
                day: "numeric",
                month: "long",
                hour: "2-digit",
                minute: "2-digit",
              }),
            })}
          </span>
          {!note.mine && <span>{t("author", { name: note.ownerName })}</span>}
        </div>
        <h1 className="text-2xl font-semibold text-balance break-words">{note.title}</h1>
        {note.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {note.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-muted px-2.5 py-0.5 text-sm text-muted-foreground"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="outline" className="h-11 gap-2 px-4" onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
            {t("edit")}
          </Button>
          <Button
            variant="outline"
            className="h-11 gap-2 px-4"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              setError(await save({ isPinned: !note.isPinned }));
              setPending(false);
            }}
          >
            {note.isPinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
            {note.isPinned ? t("unpin") : t("pin")}
          </Button>
          <Button
            variant="ghost"
            className="h-11 gap-2 px-4 text-destructive hover:text-destructive"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 aria-hidden />
            {t("delete")}
          </Button>
        </div>
        <ErrorText message={error} />
      </header>

      {note.content && (
        <div className="rounded-xl border bg-card p-4 break-words whitespace-pre-wrap">
          {note.content}
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("deleteConfirm", { title: note.title })}
        description={t("deleteText")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          setPending(true);
          try {
            await apiRequest(`/notes/${note.id}`, { method: "DELETE" });
            router.replace("/notes");
          } catch (err) {
            setError(errorMessage(err));
            setConfirmDelete(false);
          } finally {
            setPending(false);
          }
        }}
      />
    </>
  );
}
