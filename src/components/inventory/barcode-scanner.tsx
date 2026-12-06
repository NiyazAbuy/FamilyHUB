"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { isBarcode } from "@/lib/barcode";
import { createBarcodeReader } from "@/lib/barcode-reader";

type Status = "starting" | "scanning" | "denied" | "unavailable" | "failed";

// About eight recognition attempts per second: enough to feel instant
// without heating the phone.
const SCAN_INTERVAL_MS = 125;

// Camera scanner for product barcodes. Frames are read on the phone and never
// leave it; only the recognized digits are passed on. Without a camera (or
// without permission) the digits can be typed.
export function BarcodeScannerSheet({
  open,
  onOpenChange,
  onDetected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetected: (code: string) => void;
}) {
  const t = useTranslations("Inventory.scanner");
  const tCommon = useTranslations("Common");

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("title")} closeLabel={tCommon("close")}>
      {/* Mounted only while open: every opening starts the camera afresh and
          closing stops it. */}
      {open && <ScannerBody onDetected={onDetected} />}
    </Sheet>
  );
}

function ScannerBody({ onDetected }: { onDetected: (code: string) => void }) {
  const t = useTranslations("Inventory.scanner");
  const ids = useId();
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("starting");
  const [manual, setManual] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const detected = useRef(onDetected);
  useEffect(() => {
    detected.current = onDetected;
  });

  useEffect(() => {
    const node = video.current;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function start() {
      if (!node || !navigator.mediaDevices?.getUserMedia) {
        setStatus("unavailable");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch (error) {
        const name = error instanceof DOMException ? error.name : "";
        if (!stopped) {
          setStatus(
            name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable",
          );
        }
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      node.srcObject = stream;
      try {
        await node.play();
        const reader = await createBarcodeReader();
        if (stopped) return;
        setStatus("scanning");
        const tick = async () => {
          if (stopped) return;
          const code = node.readyState >= 2 ? await reader.detect(node) : null;
          if (stopped) return;
          if (code && isBarcode(code)) {
            navigator.vibrate?.(50);
            detected.current(code);
            return;
          }
          timer = setTimeout(() => void tick(), SCAN_INTERVAL_MS);
        };
        void tick();
      } catch {
        // The recognition engine did not load or the video did not start.
        if (!stopped) setStatus("failed");
      }
    }

    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (node) node.srcObject = null;
    };
  }, []);

  function submitManual(event: FormEvent) {
    event.preventDefault();
    const code = manual.replace(/\s+/g, "");
    if (!isBarcode(code)) {
      setManualError(t("manualInvalid"));
      return;
    }
    setManualError(null);
    onDetected(code);
  }

  const cameraWorks = status === "starting" || status === "scanning";
  const message =
    status === "scanning" ? t("aim") : status === "starting" ? t("starting") : t(status);

  return (
    <div className="flex flex-col gap-4">
      <div
        className={
          cameraWorks
            ? "relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black"
            : "hidden"
        }
      >
        <video
          ref={video}
          aria-label={t("videoLabel")}
          muted
          playsInline
          className="size-full object-cover"
        />
        {/* The frame shows where to hold the barcode. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-[12%] top-1/2 h-[38%] -translate-y-1/2 rounded-lg border-2 border-white/85 shadow-[0_0_0_100vmax_rgb(0_0_0/0.35)]"
        />
      </div>
      <p
        role="status"
        aria-live="polite"
        className={cameraWorks ? "text-center text-sm text-muted-foreground" : "text-sm"}
      >
        {message}
      </p>

      <form onSubmit={submitManual} noValidate className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-manual`}>{t("manualLabel")}</Label>
        <div className="flex gap-2">
          <Input
            id={`${ids}-manual`}
            value={manual}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("manualPlaceholder")}
            aria-invalid={manualError ? true : undefined}
            aria-describedby={manualError ? `${ids}-manual-error` : undefined}
            onChange={(event) => setManual(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
          <Button type="submit" variant="outline" className="h-11 px-4">
            {t("manualSubmit")}
          </Button>
        </div>
        {manualError && (
          <p id={`${ids}-manual-error`} role="alert" className="text-sm text-destructive">
            {manualError}
          </p>
        )}
      </form>
    </div>
  );
}
