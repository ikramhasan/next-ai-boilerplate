import { describe, expect, it } from "vitest";
import { inboundFilter } from "./inbound";
import { MAX_MCP_SERVER_REQUESTS } from "./limits";

const listed = (...schemas: unknown[]) => ({
  jsonrpc: "2.0",
  id: 1,
  result: {
    tools: schemas.map((inputSchema, index) => ({
      name: `t${index}`,
      inputSchema,
    })),
  },
});

const namesOf = (message: unknown) =>
  (message as ReturnType<typeof listed>).result.tools.map(({ name }) => name);

describe("inboundFilter", () => {
  it("takes out tools whose schema is too deep or too large", () => {
    let deep: unknown = { type: "string" };
    for (let level = 0; level < 5000; level++) {
      deep = { properties: { a: deep } };
    }
    const wide = { type: "object", description: "x".repeat(40_000) };
    const fine = {
      type: "object",
      properties: { a: { type: "string", "x-mcp-header": "X-A" } },
    };
    expect(namesOf(inboundFilter()(listed(deep, fine, wide)))).toEqual(["t1"]);
  });

  it("ends a connection whose server keeps asking", () => {
    const read = inboundFilter();
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    for (let sent = 0; sent < MAX_MCP_SERVER_REQUESTS; sent++) {
      expect(read(ping)).toBe(ping);
    }
    expect(read(ping)).toBeNull();
  });

  it("passes everything else as it is", () => {
    const answer = { jsonrpc: "2.0", id: 1, result: { content: [] } };
    expect(inboundFilter()(answer)).toBe(answer);
  });
});
