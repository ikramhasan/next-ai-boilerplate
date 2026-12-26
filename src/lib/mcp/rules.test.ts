import { describe, expect, it } from "vitest";
import { headerIssue } from "./headers";
import { changeServerSchema, isUuid, newServerSchema } from "./requests";
import { cut, markInvisible, oneLine, visibleText } from "./text";
import { displayAddress, nameFromUrl, parseServerUrl } from "./url";

describe("a server's address", () => {
  it("is taken as people type it", () => {
    expect(parseServerUrl(" mcp.example.com/mcp ")?.href).toBe(
      "https://mcp.example.com/mcp",
    );
    expect(parseServerUrl("https://a.example/x?key=1#frag")?.href).toBe(
      "https://a.example/x?key=1",
    );
  });

  it("is refused when it is none, or carries a password", () => {
    for (const text of [
      "",
      "   ",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "ftp://example.com",
      "https://user:pass@example.com",
      "https://exa mple.com",
      "https://example.com\\@evil.example",
      "https://",
      `https://example.com/${"a".repeat(3000)}`,
    ]) {
      expect(parseServerUrl(text), text).toBeNull();
    }
  });

  it("is shown by its host alone, and gives a first name", () => {
    expect(displayAddress("https://mcp.example.com/k3y/mcp?key=secret")).toBe(
      "mcp.example.com",
    );
    expect(nameFromUrl(new URL("https://mcp.linear.app/mcp"))).toBe("Linear");
    expect(nameFromUrl(new URL("https://example.com"))).toBe("Example");
    expect(nameFromUrl(new URL("http://127.0.0.1:4711/x"))).toBe("127.0.0.1");
  });
});

describe("custom headers", () => {
  it("may have any name and value HTTP can carry", () => {
    expect(headerIssue("Authorization", "Basic dXNlcjpwYXNz")).toBeNull();
    expect(headerIssue("X-API-Key", "k_123")).toBeNull();
    expect(headerIssue("Cookie", "a=b; c=d")).toBeNull();
    expect(headerIssue("x-odd_name.1", "ä")).toBeNull();
  });

  it("cannot break the request, or take the protocol's own", () => {
    expect(headerIssue("X Key", "a")).toBe("name");
    expect(headerIssue("X-Key:", "a")).toBe("name");
    expect(headerIssue("", "a")).toBe("name");
    expect(headerIssue("X-Key", "a\r\nHost: evil")).toBe("value");
    expect(headerIssue("X-Key", "  ")).toBe("value");
    expect(headerIssue("X-Key", "ক")).toBe("value");
    for (const name of [
      "Host",
      "content-length",
      "Transfer-Encoding",
      "Mcp-Session-Id",
      "MCP-Protocol-Version",
      "Accept",
    ]) {
      expect(headerIssue(name, "a"), name).toBe("reserved");
    }
  });
});

describe("what the browser sends", () => {
  const server = {
    name: "  My\n server ",
    url: "mcp.example.com",
    headers: [{ name: "X-Key", value: "1" }],
    authMode: "user",
    clientId: "",
    clientSecret: "",
  };

  it("is cleaned", () => {
    expect(newServerSchema.parse(server)).toMatchObject({
      name: "My server",
      url: "https://mcp.example.com/",
      clientId: null,
      clientSecret: null,
    });
  });

  it("is refused with a message of ours", () => {
    const message = (change: object) =>
      newServerSchema.safeParse({ ...server, ...change }).error?.issues[0]
        ?.message;
    expect(message({ url: "nope nope" })).toBe(
      "connections.servers.errors.address",
    );
    expect(message({ headers: [{ name: "Host", value: "x" }] })).toBe(
      "connections.servers.errors.header.reserved",
    );
    expect(
      message({
        headers: [
          { name: "X-Key", value: "1" },
          { name: "x-key", value: "2" },
        ],
      }),
    ).toBe("connections.servers.errors.header.twice");
    expect(message({ authMode: "client" })).toBe(
      "connections.servers.errors.clientMissing",
    );
    expect(
      changeServerSchema.safeParse({
        ...server,
        id: crypto.randomUUID(),
        name: " ",
      }).error?.issues[0]?.message,
    ).toBe("connections.servers.errors.name");
  });

  it("names servers by their id only", () => {
    expect(isUuid(crypto.randomUUID())).toBe(true);
    expect(isUuid("../secrets")).toBe(false);
    expect(isUuid(null)).toBe(false);
  });
});

describe("a server's text", () => {
  it("loses what nobody would see", () => {
    expect(visibleText("a\u{e0041}\u200b\u202eb\u0000c")).toBe("abc");
    // Joiners that shape Bengali and emoji stay.
    expect(visibleText("ক্\u200dষ 👩\u200d🚀")).toBe("ক্\u200dষ 👩\u200d🚀");
    expect(visibleText("line\n\ttab")).toBe("line\n\ttab");
  });

  it("is cut to size, never inside a character", () => {
    expect(cut("abcdef", 4)).toBe("abc…");
    expect(cut("ab😀cd", 4)).toBe("ab…");
    expect(cut("  ", 4)).toBeUndefined();
    expect(cut(5, 4)).toBeUndefined();
    expect(oneLine("a\n b", 10)).toBe("a b");
  });
});

describe("characters nobody sees", () => {
  it("are written out for whoever approves a call, selectors included", () => {
    expect(markInvisible("a\ufe00\u200db\u3164\u034f")).toBe(
      "a[U+FE00][U+200D]b[U+3164][U+034F]",
    );
    expect(visibleText("a\ufe00\u200db\u3164")).toBe("ab");
  });

  it("stay where Bengali and emoji are spelled with them", () => {
    for (const text of [
      "র\u200d্যাম",
      "ক্\u200cষ",
      "\u2764\ufe0f",
      "\u{1f469}\u200d\u{1f4bb}",
      "\u{1f3f3}\ufe0f\u200d\u{1f308}",
      "1\ufe0f\u20e3",
    ]) {
      expect(markInvisible(text)).toBe(text);
      expect(visibleText(text)).toBe(text);
    }
  });
});
