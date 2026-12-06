import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { readLimitedBody } from "@/lib/validation/binary";

const TYPES = ["image/jpeg", "image/png"] as const;

function upload(body: BodyInit, headers: Record<string, string>) {
  return new Request("http://localhost/upload", {
    method: "PUT",
    body,
    headers,
    // Required by Node for streamed bodies.
    duplex: "half",
  } as RequestInit);
}

function stream(chunks: number[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of chunks) controller.enqueue(new Uint8Array(size));
      controller.close();
    },
  });
}

async function errorOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe("readLimitedBody", () => {
  it("returns the bytes of an allowed type", async () => {
    const bytes = await readLimitedBody(
      upload(new Uint8Array([1, 2, 3]), { "content-type": "image/jpeg" }),
      10,
      TYPES,
    );
    expect([...bytes]).toEqual([1, 2, 3]);
  });

  it("rejects a missing or other content type", async () => {
    const missing = await errorOf(readLimitedBody(upload(new Uint8Array([1]), {}), 10, TYPES));
    expect(missing.code).toBe("VALIDATION_ERROR");
    const svg = await errorOf(
      readLimitedBody(upload("<svg/>", { "content-type": "image/svg+xml" }), 10, TYPES),
    );
    expect(svg.details?.[0]).toMatchObject({ reason: "UNSUPPORTED_IMAGE" });
  });

  it("rejects a body announced larger than the limit", async () => {
    const error = await errorOf(
      readLimitedBody(
        upload(new Uint8Array(11), { "content-type": "image/png", "content-length": "11" }),
        10,
        TYPES,
      ),
    );
    expect(error.details?.[0]).toMatchObject({ reason: "IMAGE_TOO_LARGE" });
  });

  it("stops reading a streamed body once it passes the limit", async () => {
    const error = await errorOf(
      readLimitedBody(upload(stream([6, 6, 6]), { "content-type": "image/png" }), 10, TYPES),
    );
    expect(error.details?.[0]).toMatchObject({ reason: "IMAGE_TOO_LARGE" });
  });

  it("rejects an empty body", async () => {
    const error = await errorOf(
      readLimitedBody(upload(new Uint8Array(0), { "content-type": "image/png" }), 10, TYPES),
    );
    expect(error.code).toBe("VALIDATION_ERROR");
  });
});
