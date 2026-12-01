import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getNotes } from "@/server/services/notes.service";

import { NotesView } from "./notes-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Notes");
  return { title: t("title") };
}

export default async function NotesPage() {
  const t = await getTranslations("Notes");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <NotesContent />
      </Suspense>
    </PageShell>
  );
}

async function NotesContent() {
  const { user } = await requirePageAuth("/notes");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const data = await getNotes(getDb(), user.id, active.id, { view: "all" });
  return <NotesView familyId={active.id} initial={data} />;
}
