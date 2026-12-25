import { asSchema } from "ai";
import { describe, expect, it } from "vitest";
import { manageConnectionsDataSchema } from "@/lib/connections/composio-schemas";
import samples from "@/lib/connections/fixtures/composio-samples.json";
import {
  buildManageConnectionsOutput,
  MANAGE_CONNECTIONS_INSTRUCTIONS,
  normalizeToolkits,
  type ToolkitFacts,
  UNKNOWN_OUTCOME_OUTPUT,
} from "./connection-output";
import { chatTools } from "./registry";
import {
  activeToolNames,
  BASE_TOOLS,
  CONNECTION_TOOLS,
  composioGetToolSchemasInput,
  composioManageConnectionsInput,
  composioManageConnectionsOutput,
  composioMultiExecuteInput,
  composioSearchToolsInput,
  MAX_MULTI_EXECUTE_TOOLS,
  multiExecuteUnknownOutcome,
  SERVER_TOOLS,
} from "./schemas";

/*
 * The connection tools' schemas (Composio's own examples must pass) and
 * the manage-connections output, which must never carry a link.
 */

describe("connection tool schemas", () => {
  it("accepts Composio's documented examples", () => {
    expect(
      composioSearchToolsInput.safeParse({
        queries: [
          {
            use_case: "send an email to someone",
            known_fields: "recipient_name: John",
          },
          {
            use_case: "create a meeting invite",
            known_fields: "meeting_date: tomorrow",
          },
        ],
        session: { generate_id: true },
        search_strategy: "auto",
      }).success,
    ).toBe(true);
    expect(
      composioSearchToolsInput.safeParse({
        queries: [{ use_case: "fetch Gmail emails" }],
        session: { id: "both" },
        search_strategy: "tool_search",
      }).success,
    ).toBe(true);
    expect(
      composioGetToolSchemasInput.safeParse({
        tool_slugs: ["GMAIL_SEND_EMAIL", "SLACK_SEND_MESSAGE"],
        include: ["input_schema", "output_schema"],
        session_id: "both",
      }).success,
    ).toBe(true);
    expect(
      composioManageConnectionsInput.safeParse({
        toolkits: ["gmail", "github", "slack", "googlesheets", "outlook"],
        reinitiate_all: false,
        session_id: "both",
      }).success,
    ).toBe(true);
    expect(
      composioMultiExecuteInput.safeParse({
        tools: [
          {
            tool_slug: "GMAIL_SEND_EMAIL",
            arguments: {
              body: "This is a test",
              subject: "Hello",
              to: "test@gmail.com",
            },
          },
          {
            tool_slug: "SLACK_SEND_MESSAGE",
            arguments: { channel: "#general", text: "Hello from Composio!" },
          },
          {
            tool_slug: "GITHUB_CREATE_AN_ISSUE",
            arguments: {
              body: "Description of the issue",
              labels: ["bug"],
              title: "Bug Report",
            },
          },
        ],
        thought: "Notify everyone.",
        current_step: "SENDING_MESSAGES",
        current_step_metric: "0/3 messages",
        session_id: "both",
      }).success,
    ).toBe(true);
  });

  it("keeps the tools' arguments as the model wrote them", () => {
    const args = { nested: { deep: [1, "two"] }, flag: true };
    const parsed = composioMultiExecuteInput.parse({
      tools: [{ tool_slug: "X_DO", arguments: args }],
    });
    expect(parsed.tools[0]?.arguments).toEqual(args);
  });

  it("refuses more than 50 tools, none, and missing fields", () => {
    const tool = { tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} };
    expect(
      composioMultiExecuteInput.safeParse({
        tools: Array.from({ length: MAX_MULTI_EXECUTE_TOOLS }, () => tool),
      }).success,
    ).toBe(true);
    expect(
      composioMultiExecuteInput.safeParse({
        tools: Array.from({ length: MAX_MULTI_EXECUTE_TOOLS + 1 }, () => tool),
      }).success,
    ).toBe(false);
    expect(composioMultiExecuteInput.safeParse({ tools: [] }).success).toBe(
      false,
    );
    expect(
      composioMultiExecuteInput.safeParse({ tools: [{ tool_slug: "X" }] })
        .success,
    ).toBe(false);
    expect(composioSearchToolsInput.safeParse({ queries: [] }).success).toBe(
      false,
    );
    expect(
      composioManageConnectionsInput.safeParse({ toolkits: [] }).success,
    ).toBe(false);
    expect(
      composioGetToolSchemasInput.safeParse({
        tool_slugs: Array.from({ length: 51 }, (_, i) => `T_${i}`),
      }).success,
    ).toBe(false);
  });

  it("shows the model Composio's property names, and no model field", async () => {
    const properties = async (name: keyof typeof chatTools) =>
      Object.keys(
        (
          (await asSchema(
            chatTools[name].inputSchema as Parameters<typeof asSchema>[0],
          ).jsonSchema) as {
            properties: Record<string, unknown>;
          }
        ).properties,
      ).sort();
    expect(await properties("COMPOSIO_SEARCH_TOOLS")).toEqual([
      "queries",
      "search_strategy",
      "session",
    ]);
    expect(await properties("COMPOSIO_GET_TOOL_SCHEMAS")).toEqual([
      "include",
      "session_id",
      "tool_slugs",
    ]);
    expect(await properties("COMPOSIO_MANAGE_CONNECTIONS")).toEqual([
      "reinitiate_all",
      "session_id",
      "toolkits",
    ]);
    expect(await properties("COMPOSIO_MULTI_EXECUTE_TOOL")).toEqual([
      "current_step",
      "current_step_metric",
      "session_id",
      "thought",
      "tools",
    ]);
    expect(await properties("COMPOSIO_REMOTE_WORKBENCH")).toEqual([
      "code_to_execute",
      "session_id",
    ]);
    expect(await properties("COMPOSIO_REMOTE_BASH_TOOL")).toEqual([
      "command",
      "session_id",
    ]);
  });

  it("never tells the model to print a connect link", () => {
    for (const name of CONNECTION_TOOLS) {
      const description = chatTools[name].description ?? "";
      expect(description).not.toMatch(/redirect_url|workbench tool|ad-hoc/i);
      expect(description).not.toMatch(/markdown link|clickable/i);
    }
  });

  it("keeps the tools without connections exactly as before", () => {
    expect(BASE_TOOLS).toEqual([
      "getCurrentTime",
      "sendNoteToSelf",
      "requestApproval",
      "askUser",
      "searchWeb",
      "readWebPage",
    ]);
    // Optional features' tools come last, each after the ones before it,
    // so the prefix without them is unchanged.
    expect(Object.keys(chatTools)).toEqual([
      ...BASE_TOOLS,
      ...CONNECTION_TOOLS,
      "saveMemory",
      "deleteMemory",
      ...SERVER_TOOLS,
    ]);
  });

  it("offers a feature's tools only when the feature is on", () => {
    const NONE = { connections: false, memory: false, servers: false };
    expect(activeToolNames(NONE)).toEqual(BASE_TOOLS);
    expect(activeToolNames({ ...NONE, connections: true })).toEqual([
      ...BASE_TOOLS,
      ...CONNECTION_TOOLS,
    ]);
    expect(activeToolNames({ ...NONE, memory: true })).toEqual([
      ...BASE_TOOLS,
      "saveMemory",
      "deleteMemory",
    ]);
    expect(activeToolNames({ ...NONE, servers: true })).toEqual([
      ...BASE_TOOLS,
      ...SERVER_TOOLS,
    ]);
    expect(
      activeToolNames({ connections: true, memory: true, servers: true }),
    ).toEqual(Object.keys(chatTools));
  });
});

describe("the manage-connections output", () => {
  const facts = new Map<string, ToolkitFacts>([
    [
      "googledocs",
      {
        name: "Google Docs",
        logoUrl: "https://logos.composio.dev/api/googledocs",
        authKind: "managed",
      },
    ],
    ["hackernews", { name: "Hacker News", logoUrl: null, authKind: "none" }],
    ["airtable", { name: "Airtable", logoUrl: null, authKind: "credentials" }],
  ]);

  it("maps Composio's live answer to statuses, with no link anywhere", () => {
    const data = manageConnectionsDataSchema.parse(
      samples.manageConnections.data,
    );
    const toolkits = [
      "googledocs",
      "hackernews",
      "airtable",
      "nonexistent_toolkit_xyz",
    ];
    const output = buildManageConnectionsOutput(toolkits, data.results, facts);
    expect(composioManageConnectionsOutput.parse(output)).toEqual(output);
    expect(output.connections).toEqual([
      {
        toolkit: "googledocs",
        name: "Google Docs",
        logoUrl: "https://logos.composio.dev/api/googledocs",
        status: "needs-connection",
      },
      {
        toolkit: "hackernews",
        name: "Hacker News",
        logoUrl: null,
        status: "connected",
      },
      {
        toolkit: "airtable",
        name: "Airtable",
        logoUrl: null,
        status: "needs-connection",
      },
      {
        toolkit: "nonexistent_toolkit_xyz",
        name: "nonexistent_toolkit_xyz",
        logoUrl: null,
        status: "unavailable",
        message: "This app can't be connected here.",
      },
    ]);
    expect(output.instructions).toBe(MANAGE_CONNECTIONS_INSTRUCTIONS);
    const json = JSON.stringify(output);
    // Nothing of Composio's link, its token or its instruction text.
    expect(json).not.toMatch(/connect\.composio\.dev|lk_|redirect|Share the/i);
    expect(
      json.replace(/https:\/\/logos\.composio\.dev\/[^"]*/g, ""),
    ).not.toMatch(/https?:\/\//);
  });

  it("reports unavailable toolkits and unreadable answers without asking", () => {
    const output = buildManageConnectionsOutput(
      ["notion", "gmail", "jira"],
      null,
      new Map([
        ["notion", { name: "Notion", logoUrl: null, authKind: "unavailable" }],
      ]),
    );
    expect(output.connections.map((c) => [c.toolkit, c.status])).toEqual([
      ["notion", "unavailable"],
      ["gmail", "failed"],
      ["jira", "failed"],
    ]);
  });

  it("treats an unknown status as failed", () => {
    const output = buildManageConnectionsOutput(
      ["gmail"],
      { gmail: { status: "EXPIRED" } },
      new Map(),
    );
    expect(output.connections[0]?.status).toBe("failed");
  });

  it("tells the model to show no link and to check before executing", () => {
    expect(MANAGE_CONNECTIONS_INSTRUCTIONS).toMatch(/do not write any link/);
    expect(MANAGE_CONNECTIONS_INSTRUCTIONS).toMatch(
      /COMPOSIO_MANAGE_CONNECTIONS again/,
    );
  });

  it("normalizes toolkit slugs", () => {
    expect(
      normalizeToolkits([" GoogleDocs", "googledocs", "", "Gmail"]),
    ).toEqual(["googledocs", "gmail"]);
  });

  it("has a well-formed unknown-outcome output", () => {
    expect(multiExecuteUnknownOutcome.parse(UNKNOWN_OUTCOME_OUTPUT)).toEqual(
      UNKNOWN_OUTCOME_OUTPUT,
    );
    expect(UNKNOWN_OUTCOME_OUTPUT.message).toMatch(/not known/);
  });
});
