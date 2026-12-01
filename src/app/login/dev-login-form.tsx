"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/shared/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

export function DevLoginForm({ returnTo }: { returnTo: string }) {
  const t = useTranslations("Login");
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ClientErrorCode | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiRequest("/auth/dev-login", { method: "POST", body: { name } });
      // Full navigation so server components re-read the new session cookie.
      window.location.assign(returnTo);
    } catch (err) {
      setError(errorCodeOf(err));
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={onSubmit}>
      <Label htmlFor="dev-name">{t("devNameLabel")}</Label>
      <Input
        id="dev-name"
        className="h-11"
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        maxLength={40}
        autoComplete="off"
      />
      <FormError code={error} />
      <Button type="submit" variant="outline" className="h-11" disabled={pending || !name.trim()}>
        {t("devSubmit")}
      </Button>
    </form>
  );
}
