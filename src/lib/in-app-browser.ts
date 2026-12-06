// Telegram opens links in its own in-app browser. Telegram's sign-in page
// (oauth.telegram.org) does not complete there on iOS, so our sign-in screens
// ask the user to reopen the page in a regular browser.
//
// Telegram injects `window.TelegramWebviewProxy` into its in-app browser
// (oauth.telegram.org relies on the same object); Android builds also add
// "Telegram" to the user agent.
export function isTelegramInAppBrowser(env: {
  hasWebviewProxy: boolean;
  userAgent: string;
}): boolean {
  return env.hasWebviewProxy || /\bTelegram\b/i.test(env.userAgent);
}
