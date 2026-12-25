import type { Session } from "../../e2e/chat-helpers.mts";

/*
 * One simulated person: a signed-in tab that keeps the local replica's
 * event stream open, pulls when it is told something changed, and reads
 * answers as they stream.
 */

export interface AnswerSample {
  ok: boolean;
  /** Why it failed: the refusal's code, a cut stream, the run's status. */
  reason?: string;
  /** From sending the message, in milliseconds: */
  headersMs: number;
  /** the first word of any kind (the model's reasoning comes first), */
  firstSignMs: number;
  /** the first word of the answer, */
  firstTextMs: number;
  /** the end of the stream. */
  totalMs: number;
  /** Between two arrivals of new words, after the first. */
  gapsMs: number[];
}

interface Chunk {
  type: string;
  delta?: string;
  messageMetadata?: { status?: string };
}

function parseEvents(buffer: string): { chunks: Chunk[]; rest: string } {
  const events = buffer.split("\n\n");
  const rest = events.pop() ?? "";
  const chunks = events
    .map((event) => event.replace(/^data: /, ""))
    .filter((data) => data !== "" && data !== "[DONE]")
    .map((data) => JSON.parse(data) as Chunk);
  return { chunks, rest };
}

/** Takes in one answer's chunks as they arrive. */
class AnswerReader {
  text = "";
  status: string | undefined;
  firstSignMs = Number.NaN;
  firstTextMs = Number.NaN;
  readonly gapsMs: number[] = [];
  private lastAt = Number.NaN;

  arrived(chunks: Chunk[], at: number) {
    let words = false;
    for (const chunk of chunks) {
      this.status = chunk.messageMetadata?.status ?? this.status;
      if (chunk.type !== "text-delta" && chunk.type !== "reasoning-delta") {
        continue;
      }
      words = true;
      if (chunk.type === "text-delta") {
        this.text += chunk.delta ?? "";
        this.firstTextMs = Number.isNaN(this.firstTextMs)
          ? at
          : this.firstTextMs;
      }
    }
    if (!words) {
      return;
    }
    if (Number.isNaN(this.firstSignMs)) {
      this.firstSignMs = at;
    } else {
      this.gapsMs.push(at - this.lastAt);
    }
    this.lastAt = at;
  }
}

async function refusal(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    code?: string;
    kind?: string;
    error?: { kind?: string };
  } | null;
  const code = body?.code ?? body?.kind ?? body?.error?.kind;
  return `HTTP ${response.status}${code ? ` ${code}` : ""}`;
}

const ANSWER_DEADLINE_MS = 5 * 60_000;

/** Send `prompt` in a new chat and read the whole answer. */
export async function askOnce(
  session: Session,
  prompt: string,
  expected: string,
): Promise<AnswerSample> {
  const started = performance.now();
  const since = () => performance.now() - started;
  const reader = new AnswerReader();
  let headersMs = Number.NaN;
  const sample = (reason?: string): AnswerSample => ({
    ok: reason === undefined,
    ...(reason === undefined ? {} : { reason }),
    headersMs,
    firstSignMs: reader.firstSignMs,
    firstTextMs: reader.firstTextMs,
    totalMs: since(),
    gapsMs: reader.gapsMs,
  });
  try {
    const response = await fetch(`${session.baseURL}/api/chat`, {
      method: "POST",
      headers: {
        origin: session.baseURL,
        cookie: session.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: crypto.randomUUID(),
        trigger: "submit-message",
        message: {
          id: crypto.randomUUID(),
          role: "user",
          parts: [{ type: "text", text: prompt }],
        },
      }),
      signal: AbortSignal.timeout(ANSWER_DEADLINE_MS),
    });
    headersMs = since();
    if (!(response.ok && response.body)) {
      return sample(await refusal(response));
    }
    let buffer = "";
    for await (const text of response.body.pipeThrough(
      new TextDecoderStream(),
    )) {
      const { chunks, rest } = parseEvents(buffer + text);
      buffer = rest;
      reader.arrived(chunks, since());
    }
  } catch (error) {
    return sample(error instanceof Error ? error.name : "network");
  }
  if (reader.status !== "completed") {
    return sample(`ended ${reader.status ?? "without a status"}`);
  }
  return sample(reader.text === expected ? undefined : "wrong text");
}

/** The tab's side of the local replica (docs/architecture.md). */
export class OpenTab {
  /** Pulls made, and pulls or event streams that failed. */
  pulls = 0;
  failures = 0;
  private cursor = 0;
  private pulling = false;
  private again = false;
  private readonly closed = new AbortController();
  private readonly session: Session;

  constructor(session: Session) {
    this.session = session;
  }

  open() {
    this.follow().catch(() => {
      this.failures += this.closed.signal.aborted ? 0 : 1;
    });
  }

  close() {
    this.closed.abort();
  }

  private get(path: string) {
    return fetch(`${this.session.baseURL}${path}`, {
      headers: { cookie: this.session.cookie },
      signal: this.closed.signal,
    });
  }

  private async follow() {
    while (!this.closed.signal.aborted) {
      const response = await this.get("/api/sync/events");
      if (!(response.ok && response.body)) {
        throw new Error(`events ${response.status}`);
      }
      for await (const text of response.body.pipeThrough(
        new TextDecoderStream(),
      )) {
        if (text.includes("event: poke")) {
          this.pull().catch(() => {
            this.failures += this.closed.signal.aborted ? 0 : 1;
          });
        }
      }
    }
  }

  /** One pull at a time; a hint that arrives during one asks for another. */
  private async pull() {
    if (this.pulling) {
      this.again = true;
      return;
    }
    this.pulling = true;
    try {
      do {
        this.again = false;
        const response = await this.get(`/api/sync?since=${this.cursor}`);
        if (!response.ok) {
          throw new Error(`pull ${response.status}`);
        }
        const body = (await response.json()) as {
          cursor: number;
          more: boolean;
        };
        this.pulls++;
        this.cursor = body.cursor;
        this.again ||= body.more;
      } while (this.again);
    } finally {
      this.pulling = false;
    }
  }
}
