import type messages from "../../messages/ru.json";

import type { Locale } from "./config";

// Type-safe message keys: Russian is the source of truth for the message shape.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
