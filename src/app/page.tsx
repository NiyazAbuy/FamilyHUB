import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";

export default async function HomePage() {
  const t = await getTranslations("HomePage");

  return (
    <PageShell title={t("title")}>
      <p className="text-base leading-7 text-muted-foreground">{t("subtitle")}</p>
      <Suspense fallback={<LoadingState />}>
        <HomeContent />
      </Suspense>
    </PageShell>
  );
}

async function HomeContent() {
  const t = await getTranslations("HomePage");
  const { user } = await requirePageAuth("/");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  return (
    <>
      <section className="flex flex-col gap-1">
        <p className="text-lg font-medium">{t("greeting", { name: user.firstName ?? "" })}</p>
        <p className="text-muted-foreground">{t("activeFamily", { name: active.name })}</p>
      </section>
      <Card>
        <CardHeader>
          <CardTitle>{t("statusTitle")}</CardTitle>
          <CardDescription>{t("statusDescription")}</CardDescription>
        </CardHeader>
      </Card>
      <div className="flex flex-wrap gap-3">
        <Link className={buttonVariants({ className: "h-11 px-4" })} href="/family">
          {t("openFamily")}
        </Link>
        <Link
          className={buttonVariants({ variant: "outline", className: "h-11 px-4" })}
          href="/profile"
        >
          {t("openProfile")}
        </Link>
      </div>
    </>
  );
}
