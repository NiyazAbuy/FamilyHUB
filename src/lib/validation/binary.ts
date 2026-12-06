import { AppError } from "@/lib/errors/app-error";

function invalid(reason: string, message: string): AppError {
  return new AppError("VALIDATION_ERROR", message, {
    details: [{ path: "", code: "invalid_body", reason }],
  });
}

// Reads a raw upload (e.g. a photo) of an allowed type, refusing bodies over
// `maxBytes` both by Content-Length and while streaming, so a client cannot
// make the server buffer more than the limit.
export async function readLimitedBody(
  request: Request,
  maxBytes: number,
  allowedTypes: readonly string[],
): Promise<Buffer> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (!type || !allowedTypes.includes(type)) {
    throw invalid("UNSUPPORTED_IMAGE", "Unsupported content type");
  }
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw invalid("IMAGE_TOO_LARGE", "Body too large");
  }
  if (!request.body) throw invalid("EMPTY_BODY", "Empty body");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw invalid("IMAGE_TOO_LARGE", "Body too large");
    }
    chunks.push(value);
  }
  if (total === 0) throw invalid("EMPTY_BODY", "Empty body");
  return Buffer.concat(chunks);
}
