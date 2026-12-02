"use client";

import { AlarmClock, CalendarDays, ListChecks, ShoppingCart, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { cn } from "cn";

import {
  QUICK_ADD_KINDS,
  useQuickAdd,
  type QuickAddKind,
} from "@/components/quick-add/quick-add-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, newIdempotencyKey } from "@/lib/api/client";
import { EVENT_TITLE_MAX, REMINDER_TITLE_MAX } from "@/lib/calendar";
import { parsePhrase, type ParsedRecurrence } from "@/lib/quick-parse";
import { TASK_TITLE_MAX, todayIn } from "@/lib/tasks";
import type { MemberDto } from "@/server/services/families.service";
import type {
  ShoppingItemDto,
  ShoppingListDto,
  ShoppingListSummaryDto,
} from "@/server/services/shopping.service";

import { EventFormSheet, eventHref, useCalendarErrorMessage } from "../calendar/calendar-shared";
import { useReminderError } from "../plan/reminder-shared";
import { AddItemForm } from "../shopping/[listId]/add-item-form";
import {
  ErrorText,
  rememberedShoppingList,
  rememberShoppingList,
  selectClass,
  useErrorMessage,
} from "../shopping/shopping-shared";
import { TaskFormSheet, useRecurrenceSummary, useTaskErrorMessage } from "../tasks/tasks-shared";

const KIND_ICONS: Record<QuickAddKind, LucideIcon> = {
  item: ShoppingCart,
  task: ListChecks,
  event: CalendarDays,
  reminder: AlarmClock,
};

type FullForm =
  | { kind: "task"; title: string; date: string; time: string }
  | { kind: "event"; title: string; date: string; time: string };

// The add sheet behind «＋»: a shopping item, a task, an event or a reminder
// in one or two actions. «Все поля» opens the complete task or event form.
export function QuickAddHost({
  familyId,
  timeZone,
  currentUserId,
}: {
  familyId: string;
  timeZone: string;
  currentUserId: string;
}) {
  const t = useTranslations("QuickAdd");
  const tCommon = useTranslations("Common");
  const router = useRouter();
  const { state, setOpen, setKind, openQuickAdd } = useQuickAdd();

  // PWA shortcuts open the sheet: /shopping?add=item, /plan?add=task.
  useEffect(() => {
    const url = new URL(window.location.href);
    const kind = url.searchParams.get("add");
    if (!kind || !(QUICK_ADD_KINDS as readonly string[]).includes(kind)) return;
    openQuickAdd(kind as QuickAddKind);
    url.searchParams.delete("add");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on the first load
  }, []);
  const [full, setFull] = useState<FullForm | null>(null);
  const [members, setMembers] = useState<MemberDto[] | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const tErrors = useTranslations("Errors");

  async function openFull(form: FullForm) {
    setMembersError(null);
    try {
      const list = members ?? (await apiRequest<MemberDto[]>(`/families/${familyId}/members`));
      setMembers(list);
      setOpen(false);
      setFull(form);
    } catch {
      setMembersError(tErrors("NETWORK_ERROR"));
    }
  }

  return (
    <>
      <Sheet
        open={state.open}
        onOpenChange={setOpen}
        title={t("title")}
        closeLabel={tCommon("close")}
      >
        <div role="radiogroup" aria-label={t("kindLabel")} className="grid grid-cols-4 gap-1.5">
          {QUICK_ADD_KINDS.map((kind) => {
            const Icon = KIND_ICONS[kind];
            const checked = state.kind === kind;
            return (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => setKind(kind)}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border px-1 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  checked
                    ? "border-primary bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                <Icon aria-hidden className="size-5" />
                {t(`kinds.${kind}`)}
              </button>
            );
          })}
        </div>

        {state.open && state.kind === "item" && <ItemQuickAdd familyId={familyId} />}
        {state.open && state.kind !== "item" && (
          <DatedQuickAdd
            key={state.kind}
            kind={state.kind}
            familyId={familyId}
            today={todayIn(timeZone)}
            currentUserId={currentUserId}
            onFull={(form) => void openFull(form)}
          />
        )}
        <ErrorText message={membersError} />
      </Sheet>

      {full?.kind === "task" && members && (
        <TaskFormSheet
          open
          onOpenChange={(open) => !open && setFull(null)}
          familyId={familyId}
          members={members}
          currentUserId={currentUserId}
          defaults={{ title: full.title, dueDate: full.date, dueTime: full.time }}
          onDone={({ id }) => {
            setFull(null);
            router.push(`/tasks/${id}`);
          }}
        />
      )}
      {full?.kind === "event" && members && (
        <EventFormSheet
          open
          onOpenChange={(open) => !open && setFull(null)}
          familyId={familyId}
          members={members}
          currentUserId={currentUserId}
          defaultDate={full.date || todayIn(timeZone)}
          defaults={{ title: full.title, startTime: full.time }}
          onDone={(result) => {
            setFull(null);
            router.push(eventHref({ eventId: result.id, occurrenceDate: result.occurrenceDate }));
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- shopping item

function ItemQuickAdd({ familyId }: { familyId: string }) {
  const t = useTranslations("QuickAdd");
  const errorMessage = useErrorMessage();
  const [lists, setLists] = useState<ShoppingListSummaryDto[] | null>(null);
  const [listId, setListId] = useState<string | null>(null);
  const [items, setItems] = useState<ShoppingItemDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const ids = useId();

  // The message helper is a new function on every render; reading it through
  // a ref keeps the loader stable, so the lists load once per opening.
  const errorMessageRef = useRef(errorMessage);
  useEffect(() => {
    errorMessageRef.current = errorMessage;
  });

  const loadLists = useCallback(async () => {
    try {
      const active = await apiRequest<ShoppingListSummaryDto[]>(
        `/families/${familyId}/shopping-lists?status=ACTIVE`,
      );
      setLists(active);
      const remembered = rememberedShoppingList();
      setListId(active.find((list) => list.id === remembered)?.id ?? active[0]?.id ?? null);
    } catch (err) {
      setError(errorMessageRef.current(errorCodeOf(err), null));
    }
  }, [familyId]);

  useEffect(() => {
    const timer = setTimeout(() => void loadLists(), 0);
    return () => clearTimeout(timer);
  }, [loadLists]);

  // The list's items are needed to warn about duplicates.
  useEffect(() => {
    if (!listId) return;
    let cancelled = false;
    apiRequest<{ items: ShoppingItemDto[] }>(`/shopping-lists/${listId}`)
      .then((detail) => {
        if (!cancelled) setItems(detail.items);
      })
      .catch(() => {
        // Duplicate warnings are a convenience; adding still works.
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [listId]);

  async function createDefaultList() {
    setCreating(true);
    setError(null);
    try {
      const created = await apiRequest<ShoppingListDto>(`/families/${familyId}/shopping-lists`, {
        method: "POST",
        body: { title: t("defaultListTitle") },
      });
      rememberShoppingList(created.id);
      await loadLists();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), null));
    } finally {
      setCreating(false);
    }
  }

  if (lists === null) {
    return error ? (
      <ErrorText message={error} />
    ) : (
      <p className="text-sm text-muted-foreground">{t("loading")}</p>
    );
  }

  if (lists.length === 0 || !listId) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{t("noLists")}</p>
        <Button className="h-11 self-start px-4" disabled={creating} onClick={createDefaultList}>
          {t("createDefaultList", { title: t("defaultListTitle") })}
        </Button>
        <ErrorText message={error} />
      </div>
    );
  }

  const listTitle = lists.find((list) => list.id === listId)?.title ?? "";

  return (
    <div className="flex flex-col gap-3">
      {lists.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-list`}>{t("listLabel")}</Label>
          <select
            id={`${ids}-list`}
            value={listId}
            onChange={(event) => {
              setListId(event.target.value);
              rememberShoppingList(event.target.value);
              setNotice(null);
            }}
            className={selectClass}
          >
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.title}
              </option>
            ))}
          </select>
        </div>
      )}
      <AddItemForm
        key={listId}
        familyId={familyId}
        listId={listId}
        items={items}
        categories={[]}
        autoFocus
        onAdded={(item) => {
          setItems((current) => [...current, item]);
          setNotice(t("itemAdded", { name: item.name, list: listTitle }));
        }}
        onItemUpdated={(item) => {
          setItems((current) =>
            current.map((existing) => (existing.id === item.id ? item : existing)),
          );
          setNotice(t("itemAdded", { name: item.name, list: listTitle }));
        }}
      />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>
      <ErrorText message={error} />
    </div>
  );
}

// ---------------------------------------------------------------- task, event, reminder

type Added = { title: string; href: string };

function DatedQuickAdd({
  kind,
  familyId,
  today,
  currentUserId,
  onFull,
}: {
  kind: Exclude<QuickAddKind, "item">;
  familyId: string;
  today: string;
  currentUserId: string;
  onFull: (form: FullForm) => void;
}) {
  const t = useTranslations("QuickAdd");
  const taskError = useTaskErrorMessage();
  const eventError = useCalendarErrorMessage();
  const reminderError = useReminderError();
  const ids = useId();
  const titleInput = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("");
  // Tasks may have no date; events and reminders start from today.
  const [date, setDate] = useState(kind === "task" ? "" : today);
  const [time, setTime] = useState("");
  // A date or time picked by hand wins over one read from the phrase.
  const [dateTouched, setDateTouched] = useState(false);
  const [timeTouched, setTimeTouched] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Added | null>(null);
  // Reused until the task is created, so a retry never adds it twice.
  const taskKey = useRef<string | null>(null);

  const maxLength =
    kind === "task" ? TASK_TITLE_MAX : kind === "event" ? EVENT_TITLE_MAX : REMINDER_TITLE_MAX;

  // «оплатить квартиру 25 числа каждый месяц» → title, date, repetition.
  const parsed = parsePhrase(title, today);
  const effectiveDate = dateTouched ? date : (parsed.date ?? date);
  const effectiveTime = timeTouched ? time : (parsed.time ?? time);
  const recurrence = kind === "reminder" ? null : parsed.recurrence;
  const isUrgent = kind === "task" && (urgent || parsed.urgent);
  const recognized =
    parsed.title !== "" &&
    (parsed.date !== null || parsed.time !== null || recurrence !== null || parsed.urgent);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = (recognized ? parsed.title : title).trim();
    const date = effectiveDate;
    const time = effectiveTime;
    if (!trimmed) {
      setError(t(`${kind}.titleRequired`));
      return;
    }
    if (kind === "reminder" && (!date || !time)) {
      setError(t("reminder.timeRequired"));
      return;
    }
    if (kind === "event" && !date) {
      setError(t("event.dateRequired"));
      return;
    }
    setPending(true);
    setError(null);
    setAdded(null);
    try {
      let href: string;
      if (kind === "task") {
        taskKey.current ??= newIdempotencyKey();
        const created = await apiRequest<{ id: string }>(`/families/${familyId}/tasks`, {
          method: "POST",
          idempotencyKey: taskKey.current,
          body: {
            title: trimmed,
            dueDate: date || null,
            dueTime: date && time ? time : null,
            priority: isUrgent ? "URGENT" : "MEDIUM",
            assigneeIds: [currentUserId],
            recurrence: date ? recurrence : null,
          },
        });
        taskKey.current = null;
        href = `/tasks/${created.id}`;
      } else if (kind === "event") {
        const created = await apiRequest<{ id: string; occurrenceDate: string }>(
          `/families/${familyId}/calendar-events`,
          {
            method: "POST",
            body: {
              title: trimmed,
              startDate: date,
              startTime: time || null,
              allDay: !time,
              recurrence,
            },
          },
        );
        href = eventHref({ eventId: created.id, occurrenceDate: created.occurrenceDate ?? date });
      } else {
        await apiRequest(`/families/${familyId}/reminders`, {
          method: "POST",
          body: { title: trimmed, date, time },
        });
        href = "/plan";
      }
      setAdded({ title: trimmed, href });
      setTitle("");
      setUrgent(false);
      setDateTouched(false);
      setTimeTouched(false);
      setDate(kind === "task" ? "" : today);
      setTime("");
      titleInput.current?.focus();
    } catch (err) {
      setError(
        kind === "task" ? taskError(err) : kind === "event" ? eventError(err) : reminderError(err),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-title`}>{t(`${kind}.titleLabel`)}</Label>
        <Input
          ref={titleInput}
          id={`${ids}-title`}
          value={title}
          maxLength={maxLength}
          autoFocus
          autoComplete="off"
          enterKeyHint="done"
          placeholder={t(`${kind}.placeholder`)}
          onChange={(event) => {
            setTitle(event.target.value);
            setError(null);
          }}
          className="h-11 text-base md:text-sm"
        />
        {recognized && (
          <Recognized
            title={parsed.title}
            date={effectiveDate}
            time={effectiveTime}
            recurrence={recurrence}
            urgent={isUrgent}
          />
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)] gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-date`}>
            {t("dateLabel")}
            {kind === "task" && (
              <span className="font-normal text-muted-foreground"> · {t("optional")}</span>
            )}
          </Label>
          <Input
            id={`${ids}-date`}
            type="date"
            value={effectiveDate}
            onChange={(event) => {
              setDate(event.target.value);
              setDateTouched(true);
            }}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-time`}>{t("timeLabel")}</Label>
          <Input
            id={`${ids}-time`}
            type="time"
            value={effectiveTime}
            disabled={kind === "task" && !effectiveDate}
            onChange={(event) => {
              setTime(event.target.value);
              setTimeTouched(true);
            }}
            className="h-11 text-base md:text-sm"
          />
        </div>
      </div>
      {kind === "task" && (
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={isUrgent}
            onChange={(event) => setUrgent(event.target.checked)}
            className="size-5 accent-primary"
          />
          {t("task.urgent")}
        </label>
      )}

      <ErrorText message={error} />
      {added && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(`${kind}.added`, { title: added.title })}{" "}
          <Link
            href={added.href}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("open")}
          </Link>
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 flex-1 px-5" disabled={pending}>
          {pending ? t("adding") : t("submit")}
        </Button>
        {kind !== "reminder" && (
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={() =>
              onFull({
                kind,
                title: (recognized ? parsed.title : title).trim(),
                date: effectiveDate,
                time: effectiveTime,
              })
            }
          >
            {t("allFields")}
          </Button>
        )}
      </div>
    </form>
  );
}

// What the phrase was read as, shown before saving: «Оплатить квартиру ·
// 25 декабря · каждый месяц».
function Recognized({
  title,
  date,
  time,
  recurrence,
  urgent,
}: {
  title: string;
  date: string;
  time: string;
  recurrence: ParsedRecurrence | null;
  urgent: boolean;
}) {
  const t = useTranslations("QuickAdd");
  const format = useFormatter();
  const recurrenceSummary = useRecurrenceSummary();
  const parts = [
    date
      ? format.dateTime(new Date(`${date}T00:00:00Z`), {
          weekday: "short",
          day: "numeric",
          month: "long",
          timeZone: "UTC",
        })
      : null,
    time || null,
    recurrence ? recurrenceSummary(recurrence) : null,
    urgent ? t("task.urgent") : null,
  ].filter(Boolean);
  return (
    <p role="status" className="rounded-lg bg-accent/60 px-3 py-2 text-sm">
      <span className="text-muted-foreground">{t("recognized")} </span>
      <span className="font-medium">«{title}»</span>
      {parts.length > 0 && <span> · {parts.join(" · ")}</span>}
    </p>
  );
}
