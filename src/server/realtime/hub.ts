import "server-only";

import postgres from "postgres";
import { z } from "zod";

import { REALTIME_ENTITIES, type FamilyEvent } from "@/lib/realtime";
import { getServerEnv } from "@/server/env";
import { getLogger } from "@/server/logger";

import { FAMILY_EVENTS_CHANNEL } from "./notify";

type Listener = (event: FamilyEvent) => void;

const eventSchema = z.object({
  familyId: z.uuid(),
  entity: z.enum(REALTIME_ENTITIES),
  id: z.uuid(),
  op: z.enum(["created", "updated", "deleted"]),
  listId: z.uuid().optional(),
  userId: z.uuid().optional(),
});

// One LISTEN connection per server process fans PostgreSQL notifications out
// to the SSE streams of that process (docs/ARCHITECTURE.md §7).
class FamilyEventHub {
  private readonly listeners = new Map<string, Set<Listener>>();
  private connection: Promise<unknown> | null = null;

  subscribe(familyId: string, listener: Listener): () => void {
    this.ensureListening();
    let set = this.listeners.get(familyId);
    if (!set) {
      set = new Set();
      this.listeners.set(familyId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(familyId);
    };
  }

  private ensureListening() {
    if (this.connection) return;
    // postgres.js keeps a dedicated connection for LISTEN and re-subscribes
    // automatically after reconnecting.
    const client = postgres(getServerEnv().DATABASE_URL, {
      max: 1,
      connection: { application_name: "familyhub-realtime" },
      onnotice: () => undefined,
    });
    this.connection = client
      .listen(FAMILY_EVENTS_CHANNEL, (payload) => this.dispatch(payload))
      .catch((error: unknown) => {
        getLogger().error({ err: error }, "realtime listen failed");
        this.connection = null;
        void client.end({ timeout: 1 });
      });
  }

  private dispatch(payload: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      getLogger().warn({ err: error }, "realtime payload is not JSON");
      return;
    }
    const event = eventSchema.safeParse(parsed);
    if (!event.success) {
      getLogger().warn("realtime payload has an unexpected shape");
      return;
    }
    for (const listener of this.listeners.get(event.data.familyId) ?? []) {
      listener(event.data);
    }
  }
}

const globalForHub = globalThis as unknown as { familyEventHub?: FamilyEventHub };

export function getFamilyEventHub(): FamilyEventHub {
  globalForHub.familyEventHub ??= new FamilyEventHub();
  return globalForHub.familyEventHub;
}
