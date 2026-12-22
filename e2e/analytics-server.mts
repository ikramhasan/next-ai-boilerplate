import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";

/*
 * A stand-in for the analytics provider, run by playwright.config.ts beside
 * the app: it answers both SDKs as the provider would (recording on) and
 * keeps what they send, unpacked, for e2e/analytics.spec.ts to search.
 *
 *   GET /_seen?q=<text>      how many stored requests contain the text
 *       &in=recordings|rest  only in the session recordings, or all else
 *   GET /_events?id=<id>     the events of one person
 */

const MAX_KEPT = 20_000;

interface SeenEvent {
  event: string;
  distinct_id?: string;
  properties?: Record<string, unknown>;
}

/** Each request's text: its session recordings, and everything else. */
const texts: { recordings: string; rest: string }[] = [];
const events: SeenEvent[] = [];
const paths = new Map<string, number>();

function gunzip(data: Buffer): Buffer {
  return data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
}

/** Recordings hold gzip inside JSON strings: unpack at every level. */
function unpack(value: unknown): unknown {
  if (typeof value === "string") {
    if (value.startsWith("\u001f\u008b")) {
      const text = gunzip(Buffer.from(value, "latin1")).toString();
      try {
        return unpack(JSON.parse(text));
      } catch {
        return text;
      }
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(unpack);
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, unpack(entry)]),
    );
  }
  return value;
}

function keep(list: unknown[], entry: unknown) {
  list.push(entry);
  if (list.length > MAX_KEPT) {
    list.shift();
  }
}

function receive(path: string, raw: Buffer): unknown {
  let body = gunzip(raw).toString();
  if (body.startsWith("data=")) {
    body = Buffer.from(decodeURIComponent(body.slice(5)), "base64").toString();
  }
  if (/^[\w+/]+=*$/.test(body)) {
    // The SDK's fallback without gzip: the whole body as base64.
    body = Buffer.from(body, "base64").toString();
  }
  let parsed: unknown;
  try {
    parsed = unpack(JSON.parse(body));
  } catch {
    // Kept as it is, so an unreadable format fails the test's own checks.
    const rest = `UNREADABLE ${path} ${body.slice(0, 200)}`;
    keep(texts, { recordings: "", rest });
    return { status: 1 };
  }
  const batch = (parsed as { batch?: SeenEvent[] }).batch;
  const list = batch ?? (Array.isArray(parsed) ? parsed : [parsed]);
  const isRecording = (event: SeenEvent) => event?.event === "$snapshot";
  const others = list.filter((event) => !isRecording(event));
  keep(texts, {
    recordings: JSON.stringify(list.filter(isRecording)),
    rest: JSON.stringify(
      batch ? { ...(parsed as object), batch: others } : others,
    ),
  });
  for (const event of list as SeenEvent[]) {
    if (typeof event?.event === "string") {
      keep(events, {
        ...event,
        distinct_id:
          event.distinct_id ?? (event.properties?.distinct_id as string),
      });
    }
  }
  return path.startsWith("/i/v1/")
    ? {
        results: Object.fromEntries(
          (batch ?? []).map((event) => [
            (event as { uuid?: string }).uuid,
            { result: "ok" },
          ]),
        ),
      }
    : { status: 1 };
}

const REMOTE_CONFIG = {
  supportedCompression: ["gzip-js"],
  sessionRecording: {
    endpoint: "/s/",
    recorderVersion: "v2",
    // The project's own settings never loosen what the app masks.
    masking: {
      maskAllInputs: false,
      maskTextSelector: "",
      // Would star every attribute, the styles included.
      maskAllElementAttributes: true,
    },
    consoleLogRecordingEnabled: false,
    networkPayloadCapture: { recordBody: true, recordHeaders: true },
  },
  // Everything a project's settings can turn on is on: the app decides.
  capturePerformance: { web_vitals: true, network_timing: true },
  autocapture_opt_out: false,
  heatmaps: true,
  captureDeadClicks: true,
  autocaptureExceptions: true,
  surveys: true,
  conversations: true,
  hasFeatureFlags: false,
  siteApps: [],
};

createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  response.setHeader(
    "Access-Control-Allow-Origin",
    request.headers.origin ?? "*",
  );
  response.setHeader("Access-Control-Allow-Credentials", "true");
  response.setHeader(
    "Access-Control-Allow-Headers",
    request.headers["access-control-request-headers"] ?? "*",
  );
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.end();
    return;
  }
  const answer = (body: unknown) => response.end(JSON.stringify(body));
  if (url.pathname === "/_seen") {
    const query = url.searchParams.get("q") ?? "";
    const where = url.searchParams.get("in");
    const hits = texts
      .flatMap(({ recordings, rest }) => {
        if (where === "recordings") {
          return [recordings];
        }
        return where === "rest" ? [rest] : [recordings, rest];
      })
      .filter((text) => text.includes(query));
    answer({
      count: hits.length,
      total: texts.length,
      paths: Object.fromEntries(paths),
      samples: hits.slice(0, 50).map((text) => {
        const at = text.indexOf(query);
        return text.slice(Math.max(0, at - 200), at + 200);
      }),
    });
    return;
  }
  if (url.pathname === "/_events") {
    const id = url.searchParams.get("id");
    answer(events.filter((event) => event.distinct_id === id));
    return;
  }
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    paths.set(url.pathname, (paths.get(url.pathname) ?? 0) + 1);
    if (request.method === "POST") {
      answer(receive(url.pathname, Buffer.concat(chunks)));
    } else {
      answer(REMOTE_CONFIG);
    }
  });
}).listen(Number(process.argv[2]), "127.0.0.1");
