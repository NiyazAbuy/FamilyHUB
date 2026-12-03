import { Send, Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { displayName, UserAvatar } from "@/components/shared/user-avatar";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requirePageAuth } from "@/server/auth/page-auth";

import { LogoutButton } from "./logout-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Profile");
  return { title: t("title") };
}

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
  const name = displayName(user);
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <UserAvatar name={name} photoUrl={user.photoUrl} className="size-14 text-lg" />
          <dl className="flex min-w-0 flex-col gap-3">
            <div>
              <dt className="text-sm text-muted-foreground">{t("nameLabel")}</dt>
              <dd className="truncate font-medium">{fullName}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t("usernameLabel")}</dt>
              <dd className="truncate font-medium">
                {user.username ? `@${user.username}` : t("noUsername")}
              </dd>
            </div>
          </dl>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/settings"
            className={buttonVariants({ variant: "outline", className: "h-11 gap-2 px-4" })}
          >
            <Settings aria-hidden />
            {t("settingsLink")}
          </Link>
          <Link
            href="/settings#notifications"
            className={buttonVariants({ variant: "outline", className: "h-11 gap-2 px-4" })}
          >
            <Send aria-hidden />
            {t("telegramLink")}
          </Link>
          <LogoutButton />
        </div>
      </CardContent>
    </Card>
  );
}
