import { describe, expect, it } from "vitest";
import { buildCatalogue, findResources, findTools } from "./catalogue";

const lists = (tools: unknown[], more: object = {}) =>
  buildCatalogue({
    tools,
    resources: [],
    templates: [],
    prompts: [],
    completions: false,
    ...more,
  });

const tool = (name: string, more: object = {}) => ({
  name,
  inputSchema: { type: "object" },
  ...more,
});

describe("a server's lists", () => {
  it("are cleaned of hidden text, everywhere the model reads", () => {
    const hidden = "\u{e0049}\u200b";
    const [entry] = lists([
      tool("a", {
        title: `T${hidden}`,
        description: `D${hidden}\u0000`,
        inputSchema: {
          type: "object",
          properties: { x: { type: "string", description: `P${hidden}` } },
        },
      }),
    ]).tools;
    expect(entry).toMatchObject({ title: "T", description: "D" });
    expect(JSON.stringify(entry)).toContain('"P"');
  });

  it("leave out what cannot be used", () => {
    const { tools } = lists([
      tool("good"),
      tool("good", { description: "a second one with its name" }),
      tool("hid\u200bden"),
      { name: "no schema" },
      tool("huge", {
        inputSchema: { type: "object", description: "x".repeat(40_000) },
      }),
      null,
    ]);
    expect(tools.map(({ name }) => name)).toEqual(["good"]);
    expect(tools[0]?.description).toBeUndefined();
  });

  it("keep the server's claims as claims", () => {
    const [entry] = lists([
      tool("a", {
        annotations: { readOnlyHint: "yes", destructiveHint: true },
      }),
    ]).tools;
    expect(entry?.readOnlyHint).toBeUndefined();
    expect(entry?.destructiveHint).toBe(true);
  });

  it("give a tool another fingerprint whenever anything about it changes", () => {
    const print = (more: object) =>
      lists([tool("a", more)]).tools[0]?.fingerprint;
    const first = print({ description: "one" });
    expect(print({ description: "one" })).toBe(first);
    const long = "x".repeat(5000);
    const all = [
      first,
      print({ description: "two" }),
      print({ description: `${long}1` }),
      print({ description: `${long}2` }),
      print({ description: "one", annotations: { readOnlyHint: true } }),
      print({
        description: "one",
        inputSchema: { type: "object", required: ["b"] },
      }),
    ];
    expect(new Set(all).size).toBe(all.length);
    const schema = { type: "object", title: "t" };
    expect(print({ inputSchema: schema })).toBe(
      print({ inputSchema: { title: "t", type: "object" } }),
    );
  });
});

describe("finding tools", () => {
  const servers = [
    {
      name: "Tracker",
      catalogue: lists([
        tool("create_issue", { description: "Open a new issue" }),
        tool("listProjects", { description: "Every project" }),
      ]),
    },
    {
      name: "Notes",
      catalogue: lists(
        [tool("create_note", { description: "Write it down" })],
        {
          resources: [{ uri: "notes://1", name: "Holiday plans" }],
          templates: [{ uriTemplate: "notes://{id}", name: "Any note" }],
        },
      ),
    },
  ];
  const names = (query: string) =>
    findTools(servers, query).map(({ server, tool: { name } }) => [
      server,
      name,
    ]);

  it("ranks by the words of the task", () => {
    expect(names("create an issue")[0]).toEqual(["Tracker", "create_issue"]);
    expect(names("projects")).toEqual([["Tracker", "listProjects"]]);
    expect(names("notes")[0]).toEqual(["Notes", "create_note"]);
    expect(names("weather")).toEqual([]);
  });

  it("takes an exact name for what it is", () => {
    expect(names("create_note")).toEqual([["Notes", "create_note"]]);
  });

  it("returns a handful, within a budget of schema", () => {
    const big = lists(
      Array.from({ length: 30 }, (_, index) =>
        tool(`find_${index}`, {
          inputSchema: { type: "object", description: "x".repeat(15_000) },
        }),
      ),
    );
    expect(findTools([{ name: "Big", catalogue: big }], "find")).toHaveLength(
      2,
    );
    const small = lists(
      Array.from({ length: 30 }, (_, index) => tool(`find_${index}`)),
    );
    expect(findTools([{ name: "S", catalogue: small }], "find")).toHaveLength(
      8,
    );
  });

  it("finds resources and templates", () => {
    expect(
      findResources(servers, "holiday").map(({ resource }) => resource.uri),
    ).toEqual(["notes://1"]);
    expect(findResources(servers, "note").length).toBe(2);
  });
});
