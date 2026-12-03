"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import type { NotificationSettingsDto, SettingsDto } from "@/server/services/settings.service";

import { Toggle } from "./notification-channels";

// Morning summary, quiet hours and «Новые покупки» (Phase 12C). Every change
// is saved at once; a failed save puts the previous value back.
export function NotificationSettings({ initial }: { initial: NotificationSettingsDto }) {
  const t = useTranslations("NotificationSettings");
  const tErrors = useTranslations("Errors");
  const ids = useId();
  const [settings, setSettings] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function save(patch: Partial<NotificationSettingsDto>) {
    const previous = settings;
    setSettings({ ...settings, ...patch });
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await apiRequest<SettingsDto>("/me/settings", { method: "PATCH", body: patch });
      setSettings(saved.notifications);
      setNotice(t("saved"));
    } catch (err) {
      setSettings(previous);
      setError(
        errorReasonOf(err) === "QUIET_HOURS_EMPTY" ? t("quietEmpty") : tErrors(errorCodeOf(err)),
      );
    } finally {
      setPending(false);
    }
  }

  // A time input reports "" while it is being edited; only full times are saved.
  const onTime = (field: "digestTime" | "quietStart" | "quietEnd") => (value: string) => {
    if (/^\d{2}:\d{2}$/.test(value) && value !== settings[field]) void save({ [field]: value });
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-1">
        <Toggle
          checked={settings.digestEnabled}
          disabled={pending}
          label={t("digest")}
          onChange={(digestEnabled) => void save({ digestEnabled })}
        />
        <p className="pl-8 text-xs text-muted-foreground">{t("digestHint")}</p>
        {settings.digestEnabled && (
          <TimeField
            id={`${ids}-digest`}
            label={t("digestTime")}
            value={settings.digestTime}
            disabled={pending}
            onChange={onTime("digestTime")}
          />
        )}
      </section>

      <section className="flex flex-col gap-1">
        <Toggle
          checked={settings.quietHoursEnabled}
          disabled={pending}
          label={t("quiet")}
          onChange={(quietHoursEnabled) => void save({ quietHoursEnabled })}
        />
        <p className="pl-8 text-xs text-muted-foreground">{t("quietHint")}</p>
        {settings.quietHoursEnabled && (
          <div className="flex flex-wrap gap-3">
            <TimeField
              id={`${ids}-quiet-start`}
              label={t("quietStart")}
              value={settings.quietStart}
              disabled={pending}
              onChange={onTime("quietStart")}
            />
            <TimeField
              id={`${ids}-quiet-end`}
              label={t("quietEnd")}
              value={settings.quietEnd}
              disabled={pending}
              onChange={onTime("quietEnd")}
            />
          </div>
        )}
      </section>

      <section className="flex flex-col gap-1">
        <Toggle
          checked={settings.shoppingAlerts}
          disabled={pending}
          label={t("shopping")}
          onChange={(shoppingAlerts) => void save({ shoppingAlerts })}
        />
        <p className="pl-8 text-xs text-muted-foreground">{t("shoppingHint")}</p>
      </section>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>
    </div>
  );
}

function TimeField({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  // Follows a saved or reverted value without losing what is being typed.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  return (
    <div className="flex items-center gap-2 pl-8">
      <label htmlFor={id} className="min-w-6 text-sm text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        type="time"
        step={300}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => onChange(draft)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onChange(draft);
        }}
        className="h-11 w-32 text-base md:text-sm"
      />
    </div>
  );
}
