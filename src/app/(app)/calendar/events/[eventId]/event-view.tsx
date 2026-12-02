"use client";

import { Bell, Cake, Lock, Pencil, Repeat, Trash2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import type { EditScope } from "@/lib/calendar";
import type { MemberDto } from "@/server/services/families.service";
import type { EventDetailDto } from "@/server/services/events.service";

import { ErrorText } from "../../../shopping/shopping-shared";
import { useRecurrenceSummary } from "../../../tasks/tasks-shared";
import {
  EventFormSheet,
  eventHref,
  ScopeDialog,
  useCalendarErrorMessage,
  useOccurrenceTime,
  useOffsetLabel,
} from "../../calendar-shared";

export function EventDetailView({
  initialEvent,
  members,
  currentUserId,
}: {
  initialEvent: EventDetailDto;
  members: MemberDto[];
  currentUserId: string;
}) {
  const t = useTranslations("Calendar");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const errorMessage = useCalendarErrorMessage();
  const time = useOccurrenceTime();
  const offsetLabel = useOffsetLabel();
  const recurrenceSummary = useRecurrenceSummary();
  const router = useRouter();

  const [event, setEvent] = useState(initialEvent);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editKey, setEditKey] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setEvent(
        await apiRequest<EventDetailDto>(`/events/${event.eventId}?date=${event.occurrenceDate}`),
      );
    } catch (err) {
      if (errorCodeOf(err) === "NOT_FOUND") {
        router.replace("/plan?view=month");
        return;
      }
      setError(errorMessage(err));
    }
  }, [event.eventId, event.occurrenceDate, router, errorMessage]);

  useFamilyEvents(event.familyId, {
    onChange: (signal) => {
      if (signal.entity === "event" && signal.id === event.eventId) void refresh();
    },
    onReconnect: () => void refresh(),
  });

  async function remove(scope: EditScope) {
    setPending(true);
    setError(null);
    try {
      const query = new URLSearchParams({ scope, occurrenceDate: event.occurrenceDate });
      await apiRequest(`/events/${event.eventId}?${query.toString()}`, { method: "DELETE" });
      router.replace("/plan?view=month");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
      setConfirmOpen(false);
      setScopeOpen(false);
    }
  }

  const birthday = event.kind === "BIRTHDAY";
  const date = format.dateTime(new Date(`${event.startDate}T00:00:00Z`), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
            {t(`kinds.${event.kind}`)}
          </span>
          {event.visibility === "PRIVATE" && (
            <span className="inline-flex items-center gap-1">
              <Lock aria-hidden className="size-3.5" />
              {t("private")}
            </span>
          )}
        </div>
        <h1 className="text-2xl font-semibold text-balance break-words">
          {birthday && (
            <Cake aria-hidden className="mr-2 inline size-6 align-[-3px] text-amber-600" />
          )}
          {event.title}
        </h1>
        <p className="first-letter:uppercase">
          {date} · {time(event)}
        </p>
        {event.age !== null && (
          <p className="text-sm text-muted-foreground">{t("age", { count: event.age })}</p>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="outline"
            className="h-11 gap-2 px-4"
            disabled={pending}
            onClick={() => {
              setEditKey((key) => key + 1);
              setEditOpen(true);
            }}
          >
            <Pencil aria-hidden />
            {t("detail.edit")}
          </Button>
          <Button
            variant="ghost"
            className="h-11 gap-2 px-4 text-destructive hover:text-destructive"
            disabled={pending}
            onClick={() =>
              event.recurring && !birthday ? setScopeOpen(true) : setConfirmOpen(true)
            }
          >
            <Trash2 aria-hidden />
            {t("detail.delete")}
          </Button>
        </div>
        <ErrorText message={error} />
      </header>

      {event.recurrence && (
        <p className="inline-flex items-center gap-2 text-sm">
          <Repeat aria-hidden className="size-4 text-muted-foreground" />
          {t("detail.recurrence")}: {recurrenceSummary(event.recurrence)}
        </p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold">
          <Users aria-hidden className="size-4 text-muted-foreground" />
          {t("detail.participants")}
        </h2>
        <p className="text-sm">
          {event.participants.length > 0
            ? event.participants.map((p) => p.name).join(", ")
            : t("detail.noParticipants")}
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold">
          <Bell aria-hidden className="size-4 text-muted-foreground" />
          {t("detail.reminders")}
        </h2>
        <p className="text-sm">
          {event.reminders.length > 0
            ? event.reminders.map((offset) => offsetLabel(offset, event.allDay)).join(", ")
            : t("detail.noReminders")}
        </p>
      </section>

      {event.description && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t("detail.description")}</h2>
          <p className="break-words whitespace-pre-wrap">{event.description}</p>
        </section>
      )}

      <EventFormSheet
        key={editKey}
        open={editOpen}
        onOpenChange={setEditOpen}
        familyId={event.familyId}
        members={members}
        currentUserId={currentUserId}
        event={event}
        defaultDate={event.startDate}
        onConflict={() => void refresh()}
        onDone={(result) => {
          setEditOpen(false);
          if (result.id === event.eventId && result.occurrenceDate === event.occurrenceDate) {
            void refresh();
          } else {
            router.replace(
              eventHref({ eventId: result.id, occurrenceDate: result.occurrenceDate }),
            );
          }
        }}
      />

      <ScopeDialog
        open={scopeOpen}
        mode="delete"
        onOpenChange={setScopeOpen}
        onChoose={(scope) => void remove(scope)}
      />

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("detail.deleteConfirmTitle", { title: event.title })}
        description={
          event.visibility === "PRIVATE"
            ? t("detail.deleteConfirmPrivate")
            : t("detail.deleteConfirmText")
        }
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={() => remove("ALL")}
      />
    </>
  );
}
