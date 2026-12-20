import { connection } from "next/server";
import { withUser } from "@/lib/auth/route";
import { SYNC_POKE_EVENT } from "@/lib/sync/protocol";
import { subscribe } from "@/lib/sync/server/listener";

/*
 * A hint for the local replica: `event: poke` once at the start (anything
 * may have changed while the browser was away), then whenever the user's
 * synced rows changed. It carries no data; the browser pulls
 * (`/api/sync`) to learn what changed.
 *
 * The stream ends by itself after 4 to 5 minutes (spread, so a deploy's
 * reconnects do not all arrive together): the browser reconnects
 * through `withUser`, so a session that ended stops getting
 * hints within minutes.
 */

const HEARTBEAT_MS = 25_000;
const MIN_LIFETIME_MS = 4 * 60_000;
const LIFETIME_SPREAD_MS = 60_000;

const POKE = `event: ${SYNC_POKE_EVENT}\ndata:\n\n`;
const HEARTBEAT = ": hb\n\n";

const events = withUser(async (request, { user }) => {
  const encoder = new TextEncoder();
  let stop: () => void = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const send = (text: string) => {
        if (!open) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const heartbeat = setInterval(() => send(HEARTBEAT), HEARTBEAT_MS);
      const lifetime = setTimeout(
        () => stop(),
        MIN_LIFETIME_MS + Math.random() * LIFETIME_SPREAD_MS,
      );
      const unsubscribe = subscribe(
        user.id,
        () => send(POKE),
        () => stop(),
      );
      const abort = () => stop();
      stop = () => {
        if (!open) {
          return;
        }
        open = false;
        clearInterval(heartbeat);
        clearTimeout(lifetime);
        unsubscribe();
        request.signal.removeEventListener("abort", abort);
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      request.signal.addEventListener("abort", abort);
      send(POKE);
      if (request.signal.aborted) {
        stop();
      }
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return events(request, context);
}
