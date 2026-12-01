import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { Card, CardContent } from "@/components/ui/card";
import { requirePageAuth } from "@/server/auth/page-auth";

import { LogoutButton } from "./logout-button";

export default async function ProfilePage() {
  const t = await getTranslations("Profile");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <ProfileContent />
      </Suspense>
    </PageShell>
  );
}

async function ProfileContent() {
  const t = await getTranslations("Profile");
  const { user } = await requirePageAuth("/profile");
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <dl className="flex flex-col gap-3">
          <div>
            <dt className="text-sm text-muted-foreground">{t("nameLabel")}</dt>
            <dd className="font-medium">{fullName}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t("usernameLabel")}</dt>
            <dd className="font-medium">{user.username ? `@${user.username}` : t("noUsername")}</dd>
          </div>
        </dl>
        <LogoutButton />
      </CardContent>
    </Card>
  );
}
