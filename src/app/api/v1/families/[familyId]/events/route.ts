import { z } from "zod";

import { FAMILY_EVENT_NAME, type FamilyEvent } from "@/lib/realtime";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getFamilyEventHub } from "@/server/realtime/hub";
import { isActiveMember } from "@/server/repositories/families.repository";
import { isSessionActive } from "@/server/repositories/sessions.repository";
import { requireFamilyMembership } from "@/server/services/families.service";

const paramsSchema = z.object({ familyId: uuidSchema });

const HEARTBEAT_MS = 25_000;
const ACCESS_RECHECK_MS = 30_000;

// Server-Sent Events stream of change signals for one family
// (docs/ARCHITECTURE.md §7). Access is checked when the stream opens and
// re-checked periodically, so logout or leaving the family ends the stream.
export const GET = withApiHandler<{ familyId: string }>(async (request, { params, log }) => {
  const { user, session } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const db = getDb();
  await requireFamilyMembership(db, user.id, familyId);

  const encoder = new TextEncoder();
  let stop: () => void = () => undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (!closed) controller.enqueue(encoder.encode(chunk));
      };

      const unsubscribe = getFamilyEventHub().subscribe(familyId, (event: FamilyEvent) => {
        const { entity, id, op, listId, userId } = event;
        // Events about private records reach their owner only.
        if (userId && userId !== user.id) return;
        send(
          `event: ${FAMILY_EVENT_NAME}\ndata: ${JSON.stringify({ entity, id, op, listId })}\n\n`,
        );
      });

      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      const recheck = setInterval(() => {
        void Promise.all([
          isSessionActive(db, session.id),
          isActiveMember(db, { familyId, userId: user.id }),
        ])
          .then(([sessionActive, member]) => {
            if (!sessionActive || !member) {
              send("event: revoked\ndata: {}\n\n");
              stop();
            }
          })
          .catch((error: unknown) => {
            log.warn({ err: error }, "realtime access re-check failed; closing stream");
            stop();
          });
      }, ACCESS_RECHECK_MS);

      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearInterval(recheck);
        unsubscribe();
        controller.close();
      };

      request.signal.addEventListener("abort", () => stop());
      // Reconnect delay hint for EventSource, then a ready signal.
      send(`retry: 3000\nevent: ready\ndata: {}\n\n`);
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Disable response buffering in reverse proxies.
      "X-Accel-Buffering": "no",
    },
  });
});
