import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { BrandLink } from "@/components/app-shell/app-shell";
import { InAppBrowserHint } from "@/components/shared/in-app-browser-hint";
import { LoadingState } from "@/components/shared/page-shell";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { previewInvitation } from "@/server/services/invitations.service";

import { AcceptInvitationButton } from "./accept-invitation-button";

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const t = await getTranslations("Invite");

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <BrandLink />
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <Suspense fallback={<LoadingState />}>
        <InviteContent params={params} />
      </Suspense>
    </main>
  );
}

async function InviteContent({ params }: Pick<PageProps<"/invite/[token]">, "params">) {
  const t = await getTranslations("Invite");
  const format = await getFormatter();
  const { token } = await params;
  // Invitation validity depends on the current time: evaluate per request.
  await connection();
  const preview = await previewInvitation(getDb(), token);

  if (preview.status !== "VALID") {
    return (
      <p role="alert" className="text-muted-foreground">
        {t(`status.${preview.status}`)}
      </p>
    );
  }

  const auth = await getCurrentAuth();
  const invitePath = `/invite/${encodeURIComponent(token)}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("validDescription", { name: preview.familyName })}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t("expiresAt", {
            date: format.dateTime(new Date(preview.expiresAt), {
              dateStyle: "long",
              timeStyle: "short",
            }),
          })}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {auth ? (
          <AcceptInvitationButton token={token} />
        ) : (
          <>
            <InAppBrowserHint />
            <p>{t("loginRequired")}</p>
            <a
              className={buttonVariants({ className: "h-11" })}
              href={`/login?returnTo=${encodeURIComponent(invitePath)}`}
            >
              {t("login")}
            </a>
          </>
        )}
      </CardContent>
    </Card>
  );
}
