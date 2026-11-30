import { getRequestConfig } from "next-intl/server";

import { defaultLocale } from "./config";

// Locale selection without URL prefixes. Until per-user locale settings exist
// (user_settings.locale, Phase 2+), every request uses the default locale.
export default getRequestConfig(async () => {
  const locale = defaultLocale;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
