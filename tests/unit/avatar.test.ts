import { describe, expect, it } from "vitest";

import { avatarSource, TELEGRAM_PHOTO_PATTERNS } from "@/lib/avatar";

import nextConfig from "../../next.config";

describe("avatarSource", () => {
  it("shows initials when there is no photo", () => {
    expect(avatarSource(null)).toBeNull();
    expect(avatarSource(undefined)).toBeNull();
    expect(avatarSource("")).toBeNull();
    expect(avatarSource("not a url")).toBeNull();
  });

  it("accepts Telegram profile photo URLs", () => {
    for (const url of [
      "https://t.me/i/userpic/320/abcDEF123.jpg",
      "https://cdn4.telesco.pe/file/abc.jpg",
      "https://cdn5.cdn-telegram.org/file/abc.jpg",
    ]) {
      expect(avatarSource(url)).toEqual({ kind: "remote", src: url });
    }
  });

  it("rejects other hosts, paths, schemes, ports and credentials", () => {
    for (const url of [
      "http://t.me/i/userpic/320/abc.jpg",
      "https://t.me/durov",
      "https://t.me.evil.example/i/userpic/320/abc.jpg",
      "https://telesco.pe/file/abc.jpg",
      "https://cdn4.telesco.pe.evil.example/file/abc.jpg",
      "https://t.me:8443/i/userpic/320/abc.jpg",
      "https://user:pass@t.me/i/userpic/320/abc.jpg",
      "https://example.com/avatar.jpg",
      "javascript:alert(1)",
    ]) {
      expect(avatarSource(url)).toBeNull();
    }
  });

  it("accepts inline images and nothing else inline", () => {
    const svg =
      "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E";
    expect(avatarSource(svg)).toEqual({ kind: "inline", src: svg });
    expect(avatarSource("data:image/png;base64,iVBORw0KGgo=")?.kind).toBe("inline");
    expect(avatarSource("data:text/html,<script>alert(1)</script>")).toBeNull();
  });

  it("matches the hosts the image optimizer may fetch (next.config.ts)", () => {
    expect(nextConfig.images?.remotePatterns).toEqual([...TELEGRAM_PHOTO_PATTERNS]);
  });
});
