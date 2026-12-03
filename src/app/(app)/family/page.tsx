import Link from "next/link";
import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { displayName, UserAvatar } from "@/components/shared/user-avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getMembers } from "@/server/services/families.service";
import { getPendingInvitations } from "@/server/services/invitations.service";

import { FamilySettingsForm } from "./family-settings-form";
import { InvitationsPanel } from "./invitations-panel";

export default async function FamilyPage() {
  const t = await getTranslations("Family");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <FamilyContent />
      </Suspense>
    </PageShell>
  );
}

async function FamilyContent() {
  const t = await getTranslations("Family");
  const format = await getFormatter();
  const { user } = await requirePageAuth("/family");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [members, invitations] = await Promise.all([
    getMembers(db, user.id, active.id),
    getPendingInvitations(db, user.id, active.id),
  ]);

  const formatDate = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "long", timeZone: active.timezone });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("membersTitle")}</h2>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("membersCount", { count: members.length })}
          </p>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y">
            {members.map((member) => {
              const name = displayName(member) || "—";
              return (
                <li
                  key={member.userId}
                  className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <UserAvatar name={name} photoUrl={member.photoUrl} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium break-words">
                      {name}
                      {member.userId === user.id && (
                        <span className="text-muted-foreground"> ({t("you")})</span>
                      )}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t("joinedAt", { date: formatDate(member.joinedAt) })}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <InvitationsPanel
        familyId={active.id}
        timezone={active.timezone}
        initialInvitations={invitations}
      />

      <FamilySettingsForm family={active} />

      <Link className="text-sm underline underline-offset-4" href="/onboarding">
        {t("createAnother")}
      </Link>
    </>
  );
}
