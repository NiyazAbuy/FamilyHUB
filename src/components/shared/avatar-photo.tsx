"use client";

import Image from "next/image";
import { useState } from "react";

import type { AvatarSource } from "@/lib/avatar";

// The photo fills the round avatar. If it fails to load (an outdated Telegram
// link, no network), the initials are shown instead.
export function AvatarPhoto({ source, fallback }: { source: AvatarSource; fallback: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <Image
      src={source.src}
      alt=""
      fill
      sizes="64px"
      unoptimized={source.kind === "inline"}
      className="object-cover"
      onError={() => setFailed(true)}
    />
  );
}
