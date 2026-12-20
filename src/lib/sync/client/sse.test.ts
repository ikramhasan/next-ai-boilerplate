import { describe, expect, it } from "vitest";
import { readServerSentEvents, type ServerSentEvent } from "./sse";

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

async function read(chunks: string[]) {
  const events: ServerSentEvent[] = [];
  await readServerSentEvents(streamOf(chunks), (event) => events.push(event));
  return events;
}

describe("readServerSentEvents", () => {
  it("reads named events across chunk boundaries and line endings", async () => {
    expect(
      await read([
        ": keep-alive\n\n",
        "event: po",
        "ke\r",
        "\ndata: a\r\ndata:b\n\n",
        "event: poke\r\r",
        "data: x\n",
      ]),
    ).toEqual([
      { event: "poke", data: "a\nb" },
      { event: "poke", data: "" },
    ]);
  });

  it("calls an event without a name a message", async () => {
    expect(await read(["data: hi\n\n"])).toEqual([
      { event: "message", data: "hi" },
    ]);
  });
});
