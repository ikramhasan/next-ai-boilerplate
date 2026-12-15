import { describe, expect, it } from "vitest";
import {
  type ConnectionsListState,
  connectionsHref,
  connectionsStateToParams,
  DEFAULT_CONNECTIONS_STATE,
  parseConnectionsState,
} from "./filters";

describe("connections URL state", () => {
  it("writes nothing for the defaults", () => {
    expect(connectionsStateToParams(DEFAULT_CONNECTIONS_STATE).toString()).toBe(
      "",
    );
    expect(connectionsHref(DEFAULT_CONNECTIONS_STATE)).toBe("/connections");
    expect(parseConnectionsState({})).toEqual(DEFAULT_CONNECTIONS_STATE);
  });

  it("round-trips every state", () => {
    const states: ConnectionsListState[] = [
      { q: "google docs", page: 1, filter: "all" },
      { q: "", page: 3, filter: "connected" },
      { q: "日本語 🚀 & %_?#", page: 12, filter: "all" },
    ];
    for (const state of states) {
      const params = connectionsStateToParams(state);
      expect(parseConnectionsState(params)).toEqual(state);
      expect(
        parseConnectionsState(Object.fromEntries(params.entries())),
      ).toEqual(state);
    }
  });

  it("falls back to the defaults for garbage", () => {
    expect(
      parseConnectionsState({ q: "   ", page: "abc", filter: "everything" }),
    ).toEqual(DEFAULT_CONNECTIONS_STATE);
    for (const page of ["0", "-1", "1.5", "1e3", " 2", "9999999", ""]) {
      expect(parseConnectionsState({ page }).page).toBe(1);
    }
  });

  it("keeps the page a positive integer and takes the first of repeats", () => {
    expect(parseConnectionsState({ page: "7" }).page).toBe(7);
    expect(parseConnectionsState({ page: ["4", "9"] }).page).toBe(4);
    expect(
      parseConnectionsState(new URLSearchParams("filter=connected&filter=all"))
        .filter,
    ).toBe("connected");
  });

  it("normalises the search like the catalogue does", () => {
    expect(parseConnectionsState({ q: "  slack \n  bot " }).q).toBe(
      "slack bot",
    );
    expect(parseConnectionsState({ q: "x".repeat(500) }).q).toHaveLength(100);
  });
});
