"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { FormError } from "@/components/shared/form-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiClientError, apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

type Reason = "EXPIRED" | "REVOKED" | "ALREADY_USED";
type Result = { familyId: string; alreadyMember: boolean };

function invitationReason(error: unknown): Reason | null {
  if (!(error instanceof ApiClientError) || error.code !== "UNPROCESSABLE") return null;
  const detail = error.details[0] as { reason?: Reason } | undefined;
  return detail?.reason ?? null;
}

// Acceptance is an explicit POST (never on page load), so a link preview or
// prefetch cannot join the family on the user's behalf.
export function AcceptInvitationButton({ token }: { token: string }) {
  const t = useTranslations("Invite");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [error, setError] = useState<ClientErrorCode | null>(null);

  async function accept() {
    setPending(true);
    setError(null);
    try {
      const accepted = await apiRequest<Result>("/invitations/accept", {
        method: "POST",
        body: { token },
      });
      await apiRequest("/session/active-family", {
        method: "PUT",
        body: { familyId: accepted.familyId },
      });
      setResult(accepted);
    } catch (err) {
      const failure = invitationReason(err);
      if (failure) setReason(failure);
      else if (err instanceof ApiClientError && err.code === "NOT_FOUND") setReason(null);
      setError(failure ? null : errorCodeOf(err));
    } finally {
      setPending(false);
    }
  }

  if (result) {
    return (
      <div className="flex flex-col gap-3" role="status">
        <p className="font-medium">
          {result.alreadyMember ? t("alreadyMember") : t("acceptedTitle")}
        </p>
        <a className={buttonVariants({ className: "h-11" })} href="/family">
          {t("goToFamily")}
        </a>
      </div>
    );
  }

  if (reason) {
    return (
      <p role="alert" className="text-muted-foreground">
        {t(`status.${reason}`)}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError code={error} />
      <Button className="h-11" onClick={accept} disabled={pending}>
        {pending ? t("accepting") : t("accept")}
      </Button>
    </div>
  );
}
