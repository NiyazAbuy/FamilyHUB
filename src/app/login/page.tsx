import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { BrandLink } from "@/components/app-shell/app-shell";
import { InAppBrowserHint } from "@/components/shared/in-app-browser-hint";
import { LoadingState } from "@/components/shared/page-shell";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { sanitizeReturnPath } from "@/lib/return-path";
import { getCurrentAuth } from "@/server/auth/session";
import { getTelegramOidcConfig, isDevLoginEnabled } from "@/server/services/auth.service";

import { DevLoginForm } from "./dev-login-form";

const LOGIN_ERRORS = ["denied", "expired", "failed", "unavailable"] as const;
type LoginErrorKey = (typeof LOGIN_ERRORS)[number];

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const t = await getTranslations("Login");

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <BrandLink />
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </header>
      <Suspense fallback={<LoadingState />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginContent({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const t = await getTranslations("Login");
  const params = await searchParams;
  const returnTo = sanitizeReturnPath(typeof params.returnTo === "string" ? params.returnTo : null);

  if (await getCurrentAuth()) redirect(returnTo);

  const errorKey = LOGIN_ERRORS.find((key) => key === params.error) as LoginErrorKey | undefined;
  const telegramEnabled = getTelegramOidcConfig() !== null;
  const telegramHref = `/api/v1/auth/telegram?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <>
      {errorKey && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive"
        >
          {t(`errors.${errorKey}`)}
        </p>
      )}
      {telegramEnabled && <InAppBrowserHint />}
      {telegramEnabled ? (
        <a className={buttonVariants({ className: "h-11 w-full text-base" })} href={telegramHref}>
          {t("telegramButton")}
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">{t("telegramUnavailable")}</p>
      )}
      {isDevLoginEnabled() && (
        <Card>
          <CardHeader>
            <CardTitle>{t("devTitle")}</CardTitle>
            <CardDescription>{t("devDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <DevLoginForm returnTo={returnTo} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
