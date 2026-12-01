"use client";

import { useEffect } from "react";

// Registers public/sw.js on every page so the installed PWA shows the
// offline page and can receive Web Push. Registration failures are logged
// to the console only: the app works without a service worker.
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
      console.warn("Service worker registration failed", error);
    });
  }, []);
  return null;
}
