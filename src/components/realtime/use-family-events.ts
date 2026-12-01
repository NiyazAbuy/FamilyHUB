"use client";

import { useEffect, useRef } from "react";

import { FAMILY_EVENT_NAME, type FamilyEvent } from "@/lib/realtime";

export type FamilyEventSignal = Omit<FamilyEvent, "familyId">;

type Handlers = {
  onChange: (event: FamilyEventSignal) => void;
  // Runs after the connection is restored: events may have been missed.
  onReconnect?: () => void;
};

type Listener = { current: Handlers };

// One EventSource per family, shared by every component that subscribes
// (page views, the notification bell), and closed with the last subscriber.
const connections = new Map<string, { source: EventSource; listeners: Set<Listener> }>();

function connect(familyId: string) {
  const source = new EventSource(`/api/v1/families/${familyId}/events`);
  const listeners = new Set<Listener>();
  let wasDisconnected = false;

  source.addEventListener("ready", () => {
    if (wasDisconnected) for (const listener of listeners) listener.current.onReconnect?.();
    wasDisconnected = false;
  });
  source.addEventListener(FAMILY_EVENT_NAME, (message) => {
    let signal: FamilyEventSignal;
    try {
      signal = JSON.parse(message.data) as FamilyEventSignal;
    } catch {
      // A malformed signal still means "something changed": refetch everything.
      for (const listener of listeners) listener.current.onReconnect?.();
      return;
    }
    for (const listener of listeners) listener.current.onChange(signal);
  });
  source.addEventListener("revoked", () => {
    source.close();
    connections.delete(familyId);
  });
  source.addEventListener("error", () => {
    wasDisconnected = true;
  });
  return { source, listeners };
}

// Subscribes to the family's change stream. EventSource reconnects by itself;
// the server ends the stream (`revoked`) after logout or leaving the family.
export function useFamilyEvents(familyId: string, handlers: Handlers) {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    let connection = connections.get(familyId);
    if (!connection) {
      connection = connect(familyId);
      connections.set(familyId, connection);
    }
    const listener: Listener = handlersRef;
    connection.listeners.add(listener);
    return () => {
      connection.listeners.delete(listener);
      if (connection.listeners.size === 0) {
        connection.source.close();
        connections.delete(familyId);
      }
    };
  }, [familyId]);
}
