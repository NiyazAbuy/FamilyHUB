import { SearchX } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { BrandLink } from "@/components/app-shell/app-shell";
import { EmptyState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";

export default async function NotFound() {
  const t = await getTranslations("NotFound");
  const tCommon = await getTranslations("Common");

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-10">
      <BrandLink />
      <EmptyState
        icon={SearchX}
        title={t("title")}
        description={t("description")}
        action={
          <Link href="/" className={buttonVariants({ className: "h-11 px-4" })}>
            {tCommon("toHome")}
          </Link>
        }
      />
    </main>
  );
}
