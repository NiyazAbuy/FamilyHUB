import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getMembers } from "@/server/services/families.service";
import { getTasks } from "@/server/services/tasks.service";

import { TasksView } from "./tasks-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Tasks");
  return { title: t("title") };
}

export default async function TasksPage() {
  const t = await getTranslations("Tasks");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <TasksContent />
      </Suspense>
    </PageShell>
  );
}

async function TasksContent() {
  const { user } = await requirePageAuth("/tasks");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [list, members] = await Promise.all([
    getTasks(db, user.id, active.id, { view: "all", status: "open" }),
    getMembers(db, user.id, active.id),
  ]);
  return (
    <TasksView familyId={active.id} currentUserId={user.id} members={members} initialList={list} />
  );
}
