import { describe, expect, it } from "vitest";
import type { ManagedConnection } from "@/lib/ai/tools/schemas";
import type { ConnectionStatus } from "@/lib/connections/types";
import {
  continuedApps,
  headingOf,
  isSettled,
  type LiveStatuses,
  mergedConnections,
  rowsOf,
} from "./connect-card-state";

const docs: ManagedConnection = {
  toolkit: "googledocs",
  name: "Google Docs",
  logoUrl: null,
  status: "needs-connection",
};
const gmail: ManagedConnection = {
  toolkit: "gmail",
  name: "Gmail",
  logoUrl: null,
  status: "connected",
};
const custom: ManagedConnection = {
  toolkit: "acme",
  name: "Acme",
  logoUrl: null,
  status: "unavailable",
  message: "Acme needs setup by the app's owner.",
};

function live(entries: [string, ConnectionStatus][]): LiveStatuses {
  return new Map(entries);
}

describe("the Connect card's rows", () => {
  it("shows the stored status until today's arrives", () => {
    expect(rowsOf([docs, gmail], null).map((row) => row.status)).toEqual([
      "needs-connection",
      "connected",
    ]);
  });

  it("shows today's status: connected since, or disconnected since", () => {
    const rows = rowsOf(
      [docs, gmail],
      live([
        ["googledocs", "connected"],
        ["gmail", "not-connected"],
      ]),
    );
    expect(rows.map((row) => row.status)).toEqual([
      "connected",
      "needs-connection",
    ]);
  });

  it("keeps what the tool said for apps the status route leaves out, never its sentence", () => {
    const rows = rowsOf([custom], live([]));
    expect(rows[0]).toEqual({
      slug: "acme",
      name: "Acme",
      logoUrl: null,
      status: "unavailable",
    });
  });

  it("names what the card is about", () => {
    expect(headingOf(rowsOf([docs, gmail], null))).toEqual({
      kind: "connect",
      names: ["Google Docs"],
      count: 1,
    });
    expect(
      headingOf(rowsOf([docs, gmail], live([["googledocs", "connected"]]))),
    ).toEqual({
      kind: "connected",
      names: ["Google Docs", "Gmail"],
      count: 2,
    });
    expect(headingOf(rowsOf([custom], null))).toMatchObject({
      kind: "unavailable",
      names: ["Acme"],
    });
    const many = ["a", "b", "c"].map((slug) => ({ ...docs, toolkit: slug }));
    // More than two: a count, not names.
    expect(headingOf(rowsOf(many, null))).toEqual({
      kind: "connect",
      names: null,
      count: 3,
    });
    expect(
      headingOf(rowsOf([{ ...docs, status: "failed" }], null)),
    ).toMatchObject({ kind: "failed", names: ["Google Docs"] });
    expect(headingOf(rowsOf([gmail, custom], null))).toBeNull();
  });

  it("is settled once nothing is left to connect or explain", () => {
    const news: ManagedConnection = {
      toolkit: "hackernews",
      name: "Hacker News",
      logoUrl: null,
      status: "connected",
    };
    const ready = live([["hackernews", "ready"]]);
    expect(isSettled(rowsOf([gmail], null))).toBe(true);
    expect(isSettled(rowsOf([gmail, news], ready))).toBe(true);
    // Usable, though one of them was never "connected".
    expect(headingOf(rowsOf([gmail, news], ready))).toEqual({
      kind: "ready",
      names: ["Gmail", "Hacker News"],
      count: 2,
    });
    expect(isSettled(rowsOf([docs, gmail], null))).toBe(false);
    expect(isSettled(rowsOf([gmail, custom], null))).toBe(false);
    expect(isSettled([])).toBe(false);
  });
});

describe("Continue", () => {
  const sheets: ManagedConnection = {
    toolkit: "googlesheets",
    name: "Google Sheets",
    logoUrl: null,
    status: "needs-connection",
  };

  it("is offered once every app the model asked for is connected", () => {
    const connections = [docs, sheets, gmail];
    const one = rowsOf(connections, live([["googledocs", "connected"]]));
    expect(continuedApps(connections, one, true)).toBeNull();
    const both = rowsOf(
      connections,
      live([
        ["googledocs", "connected"],
        ["googlesheets", "connected"],
      ]),
    );
    expect(continuedApps(connections, both, true)).toEqual([
      "Google Docs",
      "Google Sheets",
    ]);
  });

  it("is not offered once the conversation moved on or something runs", () => {
    const rows = rowsOf([docs], live([["googledocs", "connected"]]));
    expect(continuedApps([docs], rows, false)).toBeNull();
  });

  it("speaks for every card of the answer, the latest call per app", () => {
    // Asked for Docs, then for Docs and Sheets; a later call found Docs
    // connected, so only Sheets is still the user's to connect.
    const merged = mergedConnections([
      [docs],
      [{ ...docs, status: "connected" }, sheets],
    ]);
    expect(merged.map((connection) => connection.toolkit)).toEqual([
      "googledocs",
      "googlesheets",
    ]);
    expect(continuedApps(merged, rowsOf(merged, null), true)).toBeNull();
    const rows = rowsOf(merged, live([["googlesheets", "connected"]]));
    expect(continuedApps(merged, rows, true)).toEqual(["Google Sheets"]);
  });

  it("is not offered when nothing needed connecting", () => {
    expect(continuedApps([gmail], rowsOf([gmail], null), true)).toBeNull();
  });
});
