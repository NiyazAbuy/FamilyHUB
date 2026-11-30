import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { createLogger } from "@/server/logger";

function captureLogs() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { lines, stream };
}

describe("logger", () => {
  it("writes structured JSON with level label and service", () => {
    const { lines, stream } = captureLogs();
    createLogger("info", stream).info({ requestId: "r-1" }, "hello");

    const entry = JSON.parse(lines[0] ?? "{}");
    expect(entry).toMatchObject({
      level: "info",
      service: "familyhub",
      requestId: "r-1",
      msg: "hello",
    });
  });

  it("redacts secrets at the top level and one level deep", () => {
    const { lines, stream } = captureLogs();
    createLogger("info", stream).info(
      {
        token: "raw-session-token",
        user: { password: "hunter2" },
        headers: { cookie: "session=abc", authorization: "Bearer xyz" },
      },
      "sensitive",
    );

    const output = lines.join("");
    for (const secret of ["raw-session-token", "hunter2", "session=abc", "Bearer xyz"]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain("[REDACTED]");
  });

  it("respects the configured level", () => {
    const { lines, stream } = captureLogs();
    const log = createLogger("warn", stream);
    log.info("hidden");
    log.warn("shown");

    expect(lines).toHaveLength(1);
  });
});
