"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { FormError } from "@/components/shared/form-error";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

export function FamilySwitcher({
  activeId,
  families,
}: {
  activeId: string;
  families: { id: string; name: string }[];
}) {
  const t = useTranslations("Family");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ClientErrorCode | null>(null);

  async function onChange(familyId: string) {
    setPending(true);
    setError(null);
    try {
      await apiRequest("/session/active-family", { method: "PUT", body: { familyId } });
      window.location.reload();
    } catch (err) {
      setError(errorCodeOf(err));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="family-switcher">{t("switcherLabel")}</Label>
      <select
        id="family-switcher"
        className="h-11 rounded-lg border border-input bg-background px-3"
        defaultValue={activeId}
        disabled={pending}
        onChange={(event) => onChange(event.target.value)}
      >
        {families.map((family) => (
          <option key={family.id} value={family.id}>
            {family.name}
          </option>
        ))}
      </select>
      <FormError code={error} />
    </div>
  );
}
