"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";

export type ToastOptions = {
  message: string;
  // «Отменить»: undoes the action; the toast closes.
  onUndo?: () => void;
  // Runs once when the toast closes without undo (timeout, a newer toast,
  // leaving the page). Deletions are sent here, so «Отменить» costs nothing.
  onCommit?: () => void;
  // Extra content, e.g. a price field after «Куплено».
  extra?: ReactNode;
  durationMs?: number;
};

type ActiveToast = ToastOptions & { id: number };

const ToastContext = createContext<((toast: ToastOptions) => void) | null>(null);

const DEFAULT_DURATION_MS = 5000;

// One toast at a time, above the bottom navigation on phones. A newer toast
// commits the previous one.
export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("Common");
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const current = useRef<ActiveToast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const paused = useRef(false);
  const counter = useRef(0);

  const close = useCallback((commit: boolean) => {
    clearTimeout(timer.current);
    const active = current.current;
    current.current = null;
    setToast(null);
    if (commit) active?.onCommit?.();
  }, []);

  const arm = useCallback(
    (active: ActiveToast) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // While a field in the toast has focus it stays; blur re-arms it.
        if (!paused.current && current.current?.id === active.id) close(true);
      }, active.durationMs ?? DEFAULT_DURATION_MS);
    },
    [close],
  );

  const show = useCallback(
    (options: ToastOptions) => {
      if (current.current) close(true);
      counter.current += 1;
      const active = { ...options, id: counter.current };
      current.current = active;
      paused.current = false;
      setToast(active);
      arm(active);
    },
    [arm, close],
  );

  // Leaving the page or hiding the app must not lose a pending deletion.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden" && current.current) close(true);
    };
    document.addEventListener("visibilitychange", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      if (current.current) close(true);
    };
  }, [close]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-3 md:bottom-6"
      >
        {toast && (
          <div
            role="status"
            // Typing a price keeps the toast open.
            onFocusCapture={() => {
              paused.current = true;
            }}
            onBlurCapture={() => {
              paused.current = false;
              if (current.current) arm(current.current);
            }}
            className="pointer-events-auto flex w-full max-w-md flex-wrap items-center gap-2 rounded-xl bg-foreground px-3 py-2 text-sm text-background shadow-lg"
          >
            <span className="min-w-0 flex-1 break-words">{toast.message}</span>
            {toast.extra}
            {toast.onUndo && (
              <Button
                variant="ghost"
                className="h-11 px-3 font-semibold text-background hover:bg-background/15 hover:text-background"
                onClick={() => {
                  const undo = current.current?.onUndo;
                  close(false);
                  undo?.();
                }}
              >
                {t("undo")}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("close")}
              className="text-background hover:bg-background/15 hover:text-background"
              onClick={() => close(true)}
            >
              <X aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast needs ToastProvider");
  return show;
}
