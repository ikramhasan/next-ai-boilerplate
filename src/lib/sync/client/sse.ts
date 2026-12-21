/*
 * A minimal reader of a Server-Sent Events body: event names and data,
 * comments ignored, no retry or id handling (the events stream carries no
 * data, only a name). Read with `fetch` rather than `EventSource` so the
 * caller sees the status code (a 401 must wipe, not reconnect forever).
 */

export interface ServerSentEvent {
  event: string;
  data: string;
}

class EventParser {
  private buffer = "";
  private event = "";
  private data: string[] = [];

  constructor(private readonly onEvent: (event: ServerSentEvent) => void) {}

  /** Feeds decoded text; `final` flushes a last line without its newline. */
  push(text: string, final = false) {
    this.buffer += text;
    for (;;) {
      const match = /\r\n|\r|\n/.exec(this.buffer);
      if (!match) {
        break;
      }
      // A lone `\r` at the end may be the first half of `\r\n`.
      if (
        !final &&
        match[0] === "\r" &&
        match.index === this.buffer.length - 1
      ) {
        break;
      }
      this.line(this.buffer.slice(0, match.index));
      this.buffer = this.buffer.slice(match.index + match[0].length);
    }
  }

  private line(text: string) {
    if (text === "") {
      this.dispatch();
      return;
    }
    if (text.startsWith(":")) {
      return;
    }
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    const raw = colon === -1 ? "" : text.slice(colon + 1);
    const value = raw.startsWith(" ") ? raw.slice(1) : raw;
    if (field === "event") {
      this.event = value;
    } else if (field === "data") {
      this.data.push(value);
    }
  }

  private dispatch() {
    if (this.event !== "" || this.data.length > 0) {
      this.onEvent({
        event: this.event || "message",
        data: this.data.join("\n"),
      });
    }
    this.event = "";
    this.data = [];
  }
}

/** Reads events until the body ends; rejects when reading fails. */
export async function readServerSentEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: ServerSentEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new EventParser(onEvent);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        parser.push(decoder.decode(), true);
        return;
      }
      parser.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}
