"use client";

import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";

// Shown inside the shell when a page fails to render; navigation keeps working.
export default function SignedInError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("ErrorPage");
  const tCommon = useTranslations("Common");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-5 md:px-8 md:py-8">
      <ErrorState
        icon={CircleAlert}
        title={t("title")}
        description={t("description")}
        action={
          <Button className="h-11 px-4" onClick={reset}>
            {tCommon("retry")}
          </Button>
        }
      />
    </div>
  );
}
