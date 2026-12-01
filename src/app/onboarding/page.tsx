import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { requirePageAuth } from "@/server/auth/page-auth";

import { CreateFamilyForm } from "./create-family-form";

export default async function OnboardingPage() {
  const t = await getTranslations("Onboarding");

  return (
    <PageShell title={t("title")}>
      <p className="text-muted-foreground">{t("description")}</p>
      <Suspense fallback={<LoadingState />}>
        <OnboardingContent />
      </Suspense>
      <p className="text-sm text-muted-foreground">{t("haveInvitation")}</p>
    </PageShell>
  );
}

async function OnboardingContent() {
  await requirePageAuth("/onboarding");
  return <CreateFamilyForm />;
}
