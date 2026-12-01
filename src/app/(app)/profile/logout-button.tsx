"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FormError } from "@/components/shared/form-error";
import { Button } from "@/components/ui/button";
import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

export function LogoutButton() {
  const t = useTranslations("Profile");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ClientErrorCode | null>(null);

  async function logout() {
    setPending(true);
    setError(null);
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      // Refresh so server components re-read the changed cookies.
      router.replace("/login");
      router.refresh();
    } catch (err) {
      setError(errorCodeOf(err));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <FormError code={error} />
      <Button
        variant="outline"
        className="h-11 self-start px-4"
        onClick={logout}
        disabled={pending}
      >
        {pending ? t("loggingOut") : t("logout")}
      </Button>
    </div>
  );
}
