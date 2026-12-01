"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import { FormError } from "@/components/shared/form-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

type Invitation = { id: string; createdAt: string; expiresAt: string };
type CreatedInvitation = { invitation: Invitation; url: string };

export function InvitationsPanel({
  familyId,
  timezone,
  initialInvitations,
}: {
  familyId: string;
  timezone: string;
  initialInvitations: Invitation[];
}) {
  const t = useTranslations("Family");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const [invitations, setInvitations] = useState(initialInvitations);
  const [newLink, setNewLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<ClientErrorCode | null>(null);

  async function createInvitation() {
    setCreating(true);
    setError(null);
    setCopied(false);
    try {
      const created = await apiRequest<CreatedInvitation>(`/families/${familyId}/invitations`, {
        method: "POST",
        body: {},
      });
      setNewLink(created.url);
      setInvitations((current) => [created.invitation, ...current]);
    } catch (err) {
      setError(errorCodeOf(err));
    } finally {
      setCreating(false);
    }
  }

  async function revoke(invitationId: string) {
    if (!window.confirm(t("revokeConfirm"))) return;
    setRevokingId(invitationId);
    setError(null);
    try {
      await apiRequest(`/families/${familyId}/invitations/${invitationId}`, { method: "DELETE" });
      setInvitations((current) => current.filter((item) => item.id !== invitationId));
    } catch (err) {
      setError(errorCodeOf(err));
    } finally {
      setRevokingId(null);
    }
  }

  async function copyLink() {
    if (!newLink) return;
    try {
      await navigator.clipboard.writeText(newLink);
      setCopied(true);
    } catch {
      // Clipboard may be unavailable (permissions, insecure context): the link
      // stays visible in the field for manual copying.
      setCopied(false);
    }
  }

  const formatDate = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "long", timeStyle: "short", timeZone: timezone });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("invitationsTitle")}</h2>
        </CardTitle>
        <CardDescription>{t("invitationsDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Button className="h-11 self-start" onClick={createInvitation} disabled={creating}>
          {creating ? t("creatingInvitation") : t("createInvitation")}
        </Button>

        {newLink && (
          <div className="flex flex-col gap-2 rounded-lg border p-3">
            <Label htmlFor="invitation-link">{t("invitationLinkLabel")}</Label>
            <div className="flex gap-2">
              <Input id="invitation-link" className="h-11" value={newLink} readOnly />
              <Button variant="outline" className="h-11" onClick={copyLink}>
                {copied ? tCommon("copied") : tCommon("copy")}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{t("newInvitationHint")}</p>
          </div>
        )}

        <FormError code={error} />

        <div className="flex flex-col gap-2">
          <h3 className="font-medium">{t("pendingTitle")}</h3>
          {invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noPending")}</p>
          ) : (
            <ul className="flex flex-col divide-y" data-testid="pending-invitations">
              {invitations.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span className="text-sm">
                    {t("expiresAt", { date: formatDate(invitation.expiresAt) })}
                  </span>
                  <Button
                    variant="ghost"
                    className="h-11"
                    onClick={() => revoke(invitation.id)}
                    disabled={revokingId === invitation.id}
                  >
                    {revokingId === invitation.id ? t("revoking") : t("revoke")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
