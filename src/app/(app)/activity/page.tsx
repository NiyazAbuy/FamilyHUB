import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getActivity } from "@/server/services/activity.service";
import { getMembers } from "@/server/services/families.service";

import { ActivityView } from "./activity-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Activity");
  return { title: t("title") };
}

export default async function ActivityPage() {
  const t = await getTranslations("Activity");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <ActivityContent />
      </Suspense>
    </PageShell>
  );
}

async function ActivityContent() {
  const { user } = await requirePageAuth("/activity");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [page, members] = await Promise.all([
    getActivity(db, user.id, active.id, { limit: 50 }),
    getMembers(db, user.id, active.id),
  ]);
  return (
    <ActivityView
      familyId={active.id}
      timeZone={active.timezone}
      members={members}
      initialPage={page}
    />
  );
}
