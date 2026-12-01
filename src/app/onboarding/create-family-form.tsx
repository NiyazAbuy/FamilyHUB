"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/shared/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

const MAX_NAME_LENGTH = 80;

export function CreateFamilyForm() {
  const t = useTranslations("Onboarding");
  const router = useRouter();
  const [name, setName] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<ClientErrorCode | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setFieldError(t("nameRequired"));
    if (trimmed.length > MAX_NAME_LENGTH) return setFieldError(t("nameTooLong"));

    setFieldError(null);
    setError(null);
    setPending(true);
    try {
      const family = await apiRequest<{ id: string }>("/families", {
        method: "POST",
        body: { name: trimmed },
      });
      await apiRequest("/session/active-family", { method: "PUT", body: { familyId: family.id } });
      // Refresh so server components re-read the changed cookies.
      router.replace("/family");
      router.refresh();
    } catch (err) {
      // Keep the entered name so the user can retry.
      setError(errorCodeOf(err));
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
      <Label htmlFor="family-name">{t("nameLabel")}</Label>
      <Input
        id="family-name"
        className="h-11"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder={t("namePlaceholder")}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={fieldError ? "family-name-error" : undefined}
        maxLength={MAX_NAME_LENGTH + 20}
      />
      {fieldError && (
        <p id="family-name-error" className="text-sm text-destructive">
          {fieldError}
        </p>
      )}
      <FormError code={error} />
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
