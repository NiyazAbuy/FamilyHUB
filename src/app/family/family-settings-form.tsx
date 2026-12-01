"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/shared/form-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

const TIMEZONES = [
  "Europe/Kaliningrad",
  "Europe/Moscow",
  "Europe/Samara",
  "Asia/Yekaterinburg",
  "Asia/Omsk",
  "Asia/Novosibirsk",
  "Asia/Krasnoyarsk",
  "Asia/Irkutsk",
  "Asia/Yakutsk",
  "Asia/Vladivostok",
  "Asia/Magadan",
  "Asia/Kamchatka",
] as const;

const CURRENCIES = ["RUB", "USD", "EUR"] as const;

type FamilyFields = { id: string; name: string; timezone: string; defaultCurrency: string };

export function FamilySettingsForm({ family }: { family: FamilyFields }) {
  const t = useTranslations("Family");
  const tCommon = useTranslations("Common");
  const [values, setValues] = useState(family);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ClientErrorCode | null>(null);

  const isKnownTimezone = (TIMEZONES as readonly string[]).includes(values.timezone);
  const isKnownCurrency = (CURRENCIES as readonly string[]).includes(values.defaultCurrency);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setSaved(false);
    setError(null);
    try {
      await apiRequest(`/families/${family.id}`, {
        method: "PATCH",
        body: {
          name: values.name.trim(),
          timezone: values.timezone,
          defaultCurrency: values.defaultCurrency,
        },
      });
      setSaved(true);
    } catch (err) {
      setError(errorCodeOf(err));
    } finally {
      setPending(false);
    }
  }

  const update = (field: keyof FamilyFields) => (value: string) => {
    setSaved(false);
    setValues((current) => ({ ...current, [field]: value }));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("settingsTitle")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={onSubmit}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="family-settings-name">{t("nameLabel")}</Label>
            <Input
              id="family-settings-name"
              className="h-11"
              value={values.name}
              onChange={(event) => update("name")(event.target.value)}
              required
              maxLength={80}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="family-settings-timezone">{t("timezoneLabel")}</Label>
            <select
              id="family-settings-timezone"
              className="h-11 rounded-lg border border-input bg-background px-3"
              value={values.timezone}
              onChange={(event) => update("timezone")(event.target.value)}
            >
              {!isKnownTimezone && <option value={values.timezone}>{values.timezone}</option>}
              {TIMEZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {t(`timezones.${zone}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="family-settings-currency">{t("currencyLabel")}</Label>
            <select
              id="family-settings-currency"
              className="h-11 rounded-lg border border-input bg-background px-3"
              value={values.defaultCurrency}
              onChange={(event) => update("defaultCurrency")(event.target.value)}
            >
              {!isKnownCurrency && (
                <option value={values.defaultCurrency}>{values.defaultCurrency}</option>
              )}
              {CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {t(`currencies.${currency}`)}
                </option>
              ))}
            </select>
          </div>
          <FormError code={error} />
          {saved && (
            <p role="status" className="text-sm text-primary">
              {tCommon("saved")}
            </p>
          )}
          <Button type="submit" className="h-11" disabled={pending || !values.name.trim()}>
            {pending ? tCommon("saving") : tCommon("save")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
