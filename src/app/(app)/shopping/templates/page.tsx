import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getTemplates } from "@/server/services/templates.service";

import { ShoppingBackLink } from "../shopping-shared";

import { TemplatesView } from "./templates-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping.templates");
  return { title: t("title") };
}

export default async function TemplatesPage() {
  const t = await getTranslations("Shopping.templates");

  return (
    <PageShell back={<ShoppingBackLink />} title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <TemplatesContent />
      </Suspense>
    </PageShell>
  );
}

async function TemplatesContent() {
  const { user } = await requirePageAuth("/shopping/templates");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const templates = await getTemplates(getDb(), user.id, active.id);
  return <TemplatesView familyId={active.id} initialTemplates={templates} />;
}
