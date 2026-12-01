"use client";

import { useEffect, useRef } from "react";

import { FAMILY_EVENT_NAME, type FamilyEvent } from "@/lib/realtime";

export type FamilyEventSignal = Omit<FamilyEvent, "familyId">;

type Handlers = {
  onChange: (event: FamilyEventSignal) => void;
  // Runs after the connection is restored: events may have been missed.
  onReconnect?: () => void;
};

// Subscribes to the family's change stream. EventSource reconnects by itself;
// the server ends the stream (`revoked`) after logout or leaving the family.
export function useFamilyEvents(familyId: string, handlers: Handlers) {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const source = new EventSource(`/api/v1/families/${familyId}/events`);
    let wasDisconnected = false;

    source.addEventListener("ready", () => {
      if (wasDisconnected) handlersRef.current.onReconnect?.();
      wasDisconnected = false;
    });
    source.addEventListener(FAMILY_EVENT_NAME, (message) => {
      let signal: FamilyEventSignal;
      try {
        signal = JSON.parse(message.data) as FamilyEventSignal;
      } catch {
        // A malformed signal still means "something changed": refetch everything.
        handlersRef.current.onReconnect?.();
        return;
      }
      handlersRef.current.onChange(signal);
    });
    source.addEventListener("revoked", () => source.close());
    source.addEventListener("error", () => {
      wasDisconnected = true;
    });

    return () => source.close();
  }, [familyId]);
}
