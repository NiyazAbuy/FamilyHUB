"use client";

// Reads product barcodes from the camera video. Uses the browser's own
// BarcodeDetector where it supports these formats (Chrome on Android);
// elsewhere (iPhone Safari, desktop) the zxing-wasm ponyfill, whose
// WebAssembly is served from /vendor/zxing/ (CSP: no CDN). Loaded on demand,
// only when the scanner opens.

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "itf"] as const;

type Detected = { rawValue: string };
type Detector = { detect(source: HTMLVideoElement): Promise<Detected[]> };
type DetectorClass = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

export type BarcodeReader = { detect(source: HTMLVideoElement): Promise<string | null> };

async function nativeDetector(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Native) return null;
  try {
    const supported = await Native.getSupportedFormats();
    const formats = FORMATS.filter((format) => supported.includes(format));
    return formats.length > 0 ? new Native({ formats }) : null;
  } catch {
    // A detector that cannot list its formats is not used.
    return null;
  }
}

export async function createBarcodeReader(): Promise<BarcodeReader> {
  let detector = await nativeDetector();
  if (!detector) {
    const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
    prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) =>
          path.endsWith(".wasm") ? `/vendor/zxing/${path}` : prefix + path,
      },
      fireImmediately: true,
    });
    detector = new BarcodeDetector({ formats: [...FORMATS] });
  }
  const active = detector;
  return {
    async detect(source) {
      const [first] = await active.detect(source);
      return first?.rawValue ?? null;
    },
  };
}
