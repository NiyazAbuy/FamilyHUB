"use client";

import { AlarmClock, Check, Pencil, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useId, useState, type FormEvent } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import { REMINDER_TITLE_MAX } from "@/lib/calendar";
import type { ReminderDto } from "@/server/services/reminders.service";

import { ErrorText } from "../shopping/shopping-shared";

function useReminderError() {
  const t = useTranslations("Reminders.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (error: unknown) => {
    if (errorReasonOf(error) === "REMINDER_IN_PAST") return t("REMINDER_IN_PAST");
    const code = errorCodeOf(error);
    return code === "CONFLICT" ? tShopping("conflict") : tErrors(code);
  };
}

type Draft = { title: string; date: string; time: string };

// Title, date and time; keeps the input when saving fails.
function ReminderForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: Draft;
  submitLabel: string;
  onSubmit: (draft: Draft) => Promise<boolean>;
}) {
  const t = useTranslations("Reminders");
  const tCommon = useTranslations("Common");
  const ids = useId();
  const [draft, setDraft] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim()) {
      setError(t("titleRequired"));
      return;
    }
    if (!draft.date || !draft.time) {
      setError(t("dateRequired"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const ok = await onSubmit({ ...draft, title: draft.title.trim() });
      if (ok) setDraft(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-title`}>{t("titleLabel")}</Label>
        <Input
          id={`${ids}-title`}
          value={draft.title}
          maxLength={REMINDER_TITLE_MAX}
          placeholder={t("titlePlaceholder")}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          className="h-11 text-base md:text-sm"
        />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)] gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-date`}>{t("dateLabel")}</Label>
          <Input
            id={`${ids}-date`}
            type="date"
            value={draft.date}
            onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-time`}>{t("timeLabel")}</Label>
          <Input
            id={`${ids}-time`}
            type="time"
            value={draft.time}
            onChange={(e) => setDraft({ ...draft, time: e.target.value })}
            className="h-11 text-base md:text-sm"
          />
        </div>
      </div>
      <ErrorText message={error} />
      <Button type="submit" className="h-11 self-start px-5" disabled={pending}>
        {pending ? tCommon("saving") : submitLabel}
      </Button>
    </form>
  );
}

export function RemindersView({
  familyId,
  today,
  initialReminders,
}: {
  familyId: string;
  today: string;
  initialReminders: ReminderDto[];
}) {
  const t = useTranslations("Reminders");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const errorMessage = useReminderError();
  const [reminders, setReminders] = useState(initialReminders);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReminderDto | null>(null);
  const [deleting, setDeleting] = useState<ReminderDto | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setReminders(await apiRequest<ReminderDto[]>(`/families/${familyId}/reminders`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [familyId, errorMessage]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "reminder") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  // Errors surface inside the form, which keeps the input.
  const save = (path: string, method: "POST" | "PATCH", body: object) =>
    apiRequest(path, { method, body })
      .then(async () => {
        await refresh();
        return true;
      })
      .catch((err: unknown) => {
        throw new Error(errorMessage(err));
      });

  const when = (reminder: ReminderDto) =>
    `${format.dateTime(new Date(`${reminder.date}T00:00:00Z`), {
      weekday: "short",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    })}, ${reminder.time}`;

  const upcoming = reminders.filter((r) => r.status === "ACTIVE");
  const sent = reminders.filter((r) => r.status === "SENT");

  return (
    <>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <h2 className="text-base font-semibold">{t("newReminder")}</h2>
        <ReminderForm
          initial={{ title: "", date: today, time: "" }}
          submitLabel={t("submit")}
          onSubmit={async (draft) => {
            const ok = await save(`/families/${familyId}/reminders`, "POST", draft);
            if (ok) setNotice(t("created"));
            return ok;
          }}
        />
      </section>

      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>
      <ErrorText message={error} />

      {reminders.length === 0 ? (
        <EmptyState icon={AlarmClock} title={t("emptyTitle")} description={t("emptyDescription")} />
      ) : (
        [
          { key: "upcoming", title: t("upcoming"), items: upcoming },
          { key: "sent", title: t("sent"), items: sent },
        ]
          .filter((group) => group.items.length > 0)
          .map((group) => (
            <section key={group.key} className="flex flex-col gap-2">
              <h2 className="text-base font-semibold">
                {group.title} ({group.items.length})
              </h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {group.items.map((reminder) => (
                  <li key={reminder.id} className="flex items-center gap-1 pr-1">
                    <span className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2">
                      {reminder.status === "SENT" ? (
                        <Check aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <AlarmClock aria-hidden className="size-4 shrink-0 text-primary" />
                      )}
                      <span className="flex min-w-0 flex-col">
                        <span
                          className={cn(
                            "font-medium break-words",
                            reminder.status === "SENT" && "text-muted-foreground",
                          )}
                        >
                          {reminder.title}
                        </span>
                        <span className="text-xs text-muted-foreground first-letter:uppercase">
                          {when(reminder)}
                        </span>
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      className="size-11 shrink-0"
                      aria-label={t("edit", { title: reminder.title })}
                      onClick={() => setEditing(reminder)}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      className="size-11 shrink-0 text-muted-foreground"
                      aria-label={t("delete", { title: reminder.title })}
                      onClick={() => setDeleting(reminder)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ))
      )}

      {editing && (
        <Sheet
          open
          onOpenChange={(open) => !open && setEditing(null)}
          title={t("editTitle")}
          closeLabel={tCommon("close")}
        >
          <ReminderForm
            initial={{ title: editing.title, date: editing.date, time: editing.time }}
            submitLabel={t("save")}
            onSubmit={async (draft) => {
              const ok = await save(`/reminders/${editing.id}`, "PATCH", {
                ...draft,
                version: editing.version,
              });
              if (ok) setEditing(null);
              return ok;
            }}
          />
        </Sheet>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("deleteConfirm", { title: deleting?.title ?? "" })}
        description={t("deleteText")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          if (!deleting) return;
          setPending(true);
          try {
            await apiRequest(`/reminders/${deleting.id}`, { method: "DELETE" });
            await refresh();
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setPending(false);
            setDeleting(null);
          }
        }}
      />
    </>
  );
}
