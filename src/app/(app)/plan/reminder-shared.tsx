"use client";

import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorCodeOf, errorReasonOf } from "@/lib/api/client";
import { REMINDER_TITLE_MAX } from "@/lib/calendar";

import { ErrorText } from "../shopping/shopping-shared";

// Personal reminders: the form is shared by the «План» section and the
// quick-add sheet.

export function useReminderError() {
  const t = useTranslations("Reminders.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (error: unknown) => {
    if (errorReasonOf(error) === "REMINDER_IN_PAST") return t("REMINDER_IN_PAST");
    const code = errorCodeOf(error);
    return code === "CONFLICT" ? tShopping("conflict") : tErrors(code);
  };
}

export type ReminderDraft = { title: string; date: string; time: string };

// Title, date and time; keeps the input when saving fails.
export function ReminderForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: ReminderDraft;
  submitLabel: string;
  onSubmit: (draft: ReminderDraft) => Promise<boolean>;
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
