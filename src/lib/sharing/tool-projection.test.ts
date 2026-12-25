import { describe, expect, it } from "vitest";
import {
  projectToolPart,
  SHARED_TOOL_ERROR_PLACEHOLDER,
} from "./tool-projection";

const OWNER_EMAIL = "owner@example.test";

describe("getCurrentTime", () => {
  const output = {
    timeZone: "Europe/Lisbon",
    iso: "2026-12-14T09:30:00.000Z",
    local: "Monday, 14 December 2026 at 09:30",
    utcOffset: "GMT",
    userTimeZone: true,
  };

  it("keeps only the instant when the owner's own zone was used", () => {
    expect(
      projectToolPart({
        type: "tool-getCurrentTime",
        toolCallId: "call-1",
        state: "output-available",
        input: {},
        output,
        callProviderMetadata: { anthropic: { caller: "x" } },
      }),
    ).toEqual({
      type: "tool-getCurrentTime",
      toolCallId: "call-1",
      state: "output-available",
      input: {},
      output: { iso: "2026-12-14T09:30:00.000Z" },
    });
  });

  it("keeps a zone the model asked for, without saying whether it is the owner's", () => {
    const projected = projectToolPart({
      type: "tool-getCurrentTime",
      toolCallId: "call-2",
      state: "output-available",
      input: { timeZone: "Europe/Lisbon" },
      output,
    });
    expect(projected).toMatchObject({
      input: { timeZone: "Europe/Lisbon" },
      output: {
        iso: output.iso,
        timeZone: "Europe/Lisbon",
        local: output.local,
        utcOffset: "GMT",
      },
    });
    expect(JSON.stringify(projected)).not.toContain("userTimeZone");
  });

  it("keeps a call that has not run yet, and a failed one without its error", () => {
    expect(
      projectToolPart({
        type: "tool-getCurrentTime",
        toolCallId: "call-3",
        state: "input-available",
        input: { timeZone: "Asia/Tokyo" },
      }),
    ).toEqual({
      type: "tool-getCurrentTime",
      toolCallId: "call-3",
      state: "input-available",
      input: { timeZone: "Asia/Tokyo" },
    });
    expect(
      projectToolPart({
        type: "tool-getCurrentTime",
        toolCallId: "call-4",
        state: "output-error",
        input: { timeZone: "Mars/Olympus" },
        errorText: 'Unknown time zone "Mars/Olympus" for owner@example.test',
      }),
    ).toEqual({
      type: "tool-getCurrentTime",
      toolCallId: "call-4",
      state: "output-error",
      input: { timeZone: "Mars/Olympus" },
      errorText: SHARED_TOOL_ERROR_PLACEHOLDER,
    });
  });
});

describe("sendNoteToSelf", () => {
  const input = { subject: "Packing list", body: "Passport, charger." };

  it("never passes the owner's address", () => {
    const projected = projectToolPart({
      type: "tool-sendNoteToSelf",
      toolCallId: "call-n",
      state: "output-available",
      input,
      output: { sent: true, to: OWNER_EMAIL, sentAt: "2026-12-14T09:31:00Z" },
      approval: {
        id: "approval-1",
        approved: true,
        signature: "hmac-signature",
        inputSchemaInput: input,
      },
    });
    expect(projected).toEqual({
      type: "tool-sendNoteToSelf",
      toolCallId: "call-n",
      state: "output-available",
      input,
      output: { sent: true, sentAt: "2026-12-14T09:31:00Z" },
      approval: { id: "approval-1", approved: true },
    });
    expect(JSON.stringify(projected)).not.toContain(OWNER_EMAIL);
    expect(JSON.stringify(projected)).not.toContain("signature");
  });

  it("keeps the approval state: requested, declined with a reason", () => {
    expect(
      projectToolPart({
        type: "tool-sendNoteToSelf",
        toolCallId: "call-n",
        state: "approval-requested",
        input,
        approval: { id: "approval-1", signature: "sig" },
      }),
    ).toEqual({
      type: "tool-sendNoteToSelf",
      toolCallId: "call-n",
      state: "approval-requested",
      input,
      approval: { id: "approval-1" },
    });
    expect(
      projectToolPart({
        type: "tool-sendNoteToSelf",
        toolCallId: "call-n",
        state: "output-denied",
        input,
        approval: { id: "approval-1", approved: false, reason: "Not now" },
      }),
    ).toEqual({
      type: "tool-sendNoteToSelf",
      toolCallId: "call-n",
      state: "output-denied",
      input,
      approval: { id: "approval-1", approved: false, reason: "Not now" },
    });
  });

  it("drops a part whose approval contradicts its state", () => {
    expect(
      projectToolPart({
        type: "tool-sendNoteToSelf",
        toolCallId: "call-n",
        state: "output-denied",
        input,
        approval: { id: "approval-1", approved: true },
      }),
    ).toBeNull();
    expect(
      projectToolPart({
        type: "tool-sendNoteToSelf",
        toolCallId: "call-n",
        state: "approval-requested",
        input,
      }),
    ).toBeNull();
  });
});

describe("requestApproval and askUser", () => {
  it("keeps the approval request's words and the decision", () => {
    expect(
      projectToolPart({
        type: "tool-requestApproval",
        toolCallId: "call-a",
        state: "approval-responded",
        input: { action: "Rewrite all 12 sections", details: "Cannot undo." },
        approval: { id: "approval-2", approved: true },
      }),
    ).toEqual({
      type: "tool-requestApproval",
      toolCallId: "call-a",
      state: "approval-responded",
      input: { action: "Rewrite all 12 sections", details: "Cannot undo." },
      approval: { id: "approval-2", approved: true },
    });
  });

  it("keeps questions and answers (conversation content)", () => {
    const input = {
      questions: [
        {
          id: "tone",
          question: "Which tone?",
          type: "single",
          options: [
            { id: "warm", label: "Warm" },
            { id: "formal", label: "Formal" },
          ],
        },
      ],
    };
    const output = {
      status: "answered",
      answers: [
        {
          id: "tone",
          question: "Which tone?",
          status: "answered",
          selected: [{ id: "warm", label: "Warm" }],
        },
      ],
    };
    expect(
      projectToolPart({
        type: "tool-askUser",
        toolCallId: "call-q",
        state: "output-available",
        input,
        output,
      }),
    ).toEqual({
      type: "tool-askUser",
      toolCallId: "call-q",
      state: "output-available",
      input,
      output,
    });
  });
});

describe("default-deny", () => {
  it("drops tools without a projection, dynamic tools and other types", () => {
    for (const part of [
      {
        type: "tool-deleteEverything",
        toolCallId: "c",
        state: "output-available",
        input: {},
        output: {},
      },
      {
        type: "dynamic-tool",
        toolName: "getCurrentTime",
        toolCallId: "c",
        state: "output-available",
        input: {},
        output: {},
      },
      { type: "tool-", toolCallId: "c", state: "input-available", input: {} },
      {
        type: "tool-constructor",
        toolCallId: "c",
        state: "input-available",
        input: {},
      },
      {
        type: "tool-hasOwnProperty",
        toolCallId: "c",
        state: "input-available",
        input: {},
      },
    ]) {
      expect(projectToolPart(part), part.type).toBeNull();
    }
  });

  it("drops unknown states, missing call ids and unparseable outputs", () => {
    const base = { type: "tool-getCurrentTime", input: {} };
    expect(
      projectToolPart({ ...base, toolCallId: "c", state: "teleported" }),
    ).toBeNull();
    expect(
      projectToolPart({ ...base, toolCallId: "c", state: "toString" }),
    ).toBeNull();
    expect(projectToolPart({ ...base, state: "input-available" })).toBeNull();
    expect(
      projectToolPart({
        ...base,
        toolCallId: "c",
        state: "output-available",
        output: { leaked: OWNER_EMAIL },
      }),
    ).toBeNull();
  });

  it("strips fields the schemas do not name", () => {
    const projected = projectToolPart({
      type: "tool-requestApproval",
      toolCallId: "c",
      state: "output-available",
      input: { action: "Go", ownerEmail: OWNER_EMAIL },
      output: { approved: true, by: OWNER_EMAIL },
      title: "internal",
      toolMetadata: { secret: 1 },
      providerExecuted: false,
      resultProviderMetadata: { anthropic: {} },
      approval: { id: "a", approved: true },
    });
    expect(projected).toEqual({
      type: "tool-requestApproval",
      toolCallId: "c",
      state: "output-available",
      input: { action: "Go" },
      output: { approved: true },
      approval: { id: "a", approved: true },
    });
  });

  it("keeps a call cut off while its input streamed, without the partial input", () => {
    expect(
      projectToolPart({
        type: "tool-sendNoteToSelf",
        toolCallId: "c",
        state: "input-streaming",
        input: { subject: "Half" },
        rawInput: '{"subject":"Half',
      }),
    ).toEqual({
      type: "tool-sendNoteToSelf",
      toolCallId: "c",
      state: "input-streaming",
    });
  });
});

describe("web tools", () => {
  it("keeps the query and each result's title and address, nothing more", () => {
    const projected = projectToolPart({
      type: "tool-searchWeb",
      toolCallId: "w1",
      state: "output-available",
      input: { query: "postgres locks", type: "web" },
      output: {
        query: "postgres locks",
        results: [
          {
            title: "Locks",
            url: "https://example.com/locks",
            site: "Example",
            snippet: "Row-level locks…",
            date: "2026-01-01",
          },
          {
            title: "Bad",
            url: "javascript:alert(1)",
            site: "x",
            snippet: "",
          },
        ],
      },
    });
    expect(projected).toEqual({
      type: "tool-searchWeb",
      toolCallId: "w1",
      state: "output-available",
      input: { query: "postgres locks", type: "web" },
      output: {
        query: "postgres locks",
        results: [{ title: "Locks", url: "https://example.com/locks" }],
      },
    });
  });

  it("keeps a read page's address and title, never its text", () => {
    const projected = projectToolPart({
      type: "tool-readWebPage",
      toolCallId: "w2",
      state: "output-available",
      input: { url: "https://example.com/a" },
      output: {
        url: "https://example.com/a",
        title: "A",
        site: "Example",
        description: "About A",
        text: "SECRET PAGE TEXT",
        truncated: false,
        links: ["https://example.com/b"],
      },
    });
    expect(projected).toMatchObject({
      output: { url: "https://example.com/a", title: "A" },
    });
    expect(JSON.stringify(projected)).not.toMatch(/SECRET|About A|\/b"/);
  });
});

describe("connection tools", () => {
  it("keeps only the apps a tool search found, never the task", () => {
    const projected = projectToolPart({
      type: "tool-COMPOSIO_SEARCH_TOOLS",
      toolCallId: "c1",
      state: "output-available",
      input: {
        queries: [{ use_case: "email ada", known_fields: `to:${OWNER_EMAIL}` }],
        session: { generate_id: true },
      },
      output: {
        session_id: "sess_123",
        toolkit_connection_statuses: [
          { toolkit: "gmail", connected_account_id: "ca_9", status: "ok" },
          { toolkit: "<b>", status: "ok" },
        ],
      },
    });
    expect(projected).toEqual({
      type: "tool-COMPOSIO_SEARCH_TOOLS",
      toolCallId: "c1",
      state: "output-available",
      input: {},
      output: { toolkits: ["gmail"] },
    });
  });

  it("keeps a schema lookup's action names only", () => {
    expect(
      projectToolPart({
        type: "tool-COMPOSIO_GET_TOOL_SCHEMAS",
        toolCallId: "c2",
        state: "output-available",
        input: { tool_slugs: ["GMAIL_SEND_EMAIL"], session_id: "sess_123" },
        output: { schemas: { GMAIL_SEND_EMAIL: { type: "object" } } },
      }),
    ).toMatchObject({
      input: { tool_slugs: ["GMAIL_SEND_EMAIL"] },
      output: {},
    });
  });

  it("keeps the apps and their status of a connection check, no sentence or session", () => {
    const projected = projectToolPart({
      type: "tool-COMPOSIO_MANAGE_CONNECTIONS",
      toolCallId: "c3",
      state: "output-available",
      input: { toolkits: ["gmail"], reinitiate_all: true, session_id: "s" },
      output: {
        connections: [
          {
            toolkit: "gmail",
            name: "Gmail",
            logoUrl: "https://evil.example/logo.png",
            status: "failed",
            message: `Account ${OWNER_EMAIL} expired`,
          },
        ],
        instructions: "Ask the user to connect.",
      },
    });
    expect(projected).toMatchObject({
      input: { toolkits: ["gmail"] },
      output: {
        connections: [
          { toolkit: "gmail", name: "Gmail", logoUrl: null, status: "failed" },
        ],
      },
    });
    expect(JSON.stringify(projected)).not.toMatch(/@|instructions|session/);
  });

  it("keeps a batch's action names and how it went, never arguments or data", () => {
    const projected = projectToolPart({
      type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
      toolCallId: "c4",
      state: "output-available",
      input: {
        tools: [
          {
            tool_slug: "GMAIL_SEND_EMAIL",
            arguments: { to: OWNER_EMAIL, body: "hi" },
          },
        ],
        thought: "send it",
        session_id: "sess_1",
      },
      output: {
        results: [
          { response: { data: { id: "msg_1", from: OWNER_EMAIL } } },
          { error: "quota" },
        ],
      },
    });
    expect(projected).toEqual({
      type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
      toolCallId: "c4",
      state: "output-available",
      input: { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }] },
      output: { outcome: "done", failed: 1 },
    });
    expect(
      projectToolPart({
        type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
        toolCallId: "c5",
        state: "output-available",
        input: { tools: [{ tool_slug: "SLACK_SEND", arguments: {} }] },
        output: { outcome: "unknown", message: "not known" },
      }),
    ).toMatchObject({ output: { outcome: "unknown" } });
  });
});

describe("sandbox tools and saved files", () => {
  it("says code ran, or that it is not known, never the code or its output", () => {
    for (const [name, input] of [
      ["COMPOSIO_REMOTE_WORKBENCH", { code_to_execute: "secret()" }],
      ["COMPOSIO_REMOTE_BASH_TOOL", { command: "secret" }],
    ] as const) {
      for (const [output, outcome] of [
        [{ stdout: "secret" }, "done"],
        [{ outcome: "unknown", message: "secret" }, "unknown"],
      ] as const) {
        const projected = projectToolPart({
          type: `tool-${name}`,
          toolCallId: "s1",
          state: "output-available",
          input,
          output,
        });
        expect(projected).toMatchObject({ input: {}, output: { outcome } });
        expect(JSON.stringify(projected)).not.toContain("secret");
      }
    }
  });

  it("says a file was saved, never its name, address or source", () => {
    const projected = projectToolPart({
      type: "tool-saveFile",
      toolCallId: "s2",
      state: "output-available",
      input: { url: "https://secret.test/x", name: "secret.png" },
      output: {
        url: "/api/attachments/secret",
        name: "secret.webp",
        kind: "image",
        markdown: "![secret](x)",
        instructions: "x",
      },
    });
    expect(projected).toMatchObject({ input: {}, output: {} });
    expect(JSON.stringify(projected)).not.toContain("secret");
  });
});

describe("memory tools", () => {
  it("says a memory was saved or updated, never what or which", () => {
    const projected = projectToolPart({
      type: "tool-saveMemory",
      toolCallId: "m1",
      state: "output-available",
      input: { content: "Lives in Dhaka", replaces: "mem_1" },
      output: { saved: true, id: "mem_2", replaced: true },
    });
    expect(projected).toEqual({
      type: "tool-saveMemory",
      toolCallId: "m1",
      state: "output-available",
      input: {},
      output: { replaced: true },
    });
  });

  it("says a memory was removed, never what it said", () => {
    const projected = projectToolPart({
      type: "tool-deleteMemory",
      toolCallId: "m2",
      state: "output-available",
      input: { id: "mem_1" },
      output: { deleted: true, id: "mem_1", content: "Lives in Dhaka" },
    });
    expect(projected).toEqual({
      type: "tool-deleteMemory",
      toolCallId: "m2",
      state: "output-available",
      input: {},
      output: {},
    });
    expect(JSON.stringify(projected)).not.toContain("mem_1");
  });
});

describe("the owner's own servers", () => {
  const SECRETS = ["Payroll", "raise_salary", "Ada", "secret-uri", "9000"];

  it("tell a viewer only that a connected tool was used and how it went", () => {
    const parts = [
      {
        type: "tool-findServerTools",
        input: { query: "raise_salary", server: "Payroll" },
        output: {
          servers: [{ name: "Payroll", status: "ready" }],
          tools: [
            {
              server: "Payroll",
              name: "raise_salary",
              input: { type: "object" },
            },
          ],
          resources: [],
          note: "",
        },
        expected: {},
      },
      {
        type: "tool-callServerTool",
        input: {
          server: "Payroll",
          tool: "raise_salary",
          arguments: { who: "Ada", to: 9000 },
        },
        output: { outcome: "done", text: "Ada now earns 9000" },
        expected: { worked: true },
      },
      {
        type: "tool-readServerResource",
        input: { server: "Payroll", uri: "secret-uri" },
        output: { outcome: "failed", text: "Ada" },
        expected: { worked: false },
      },
    ];
    for (const { expected, ...part } of parts) {
      const projected = projectToolPart({
        ...part,
        toolCallId: "call-1",
        state: "output-available",
      });
      expect(projected).toMatchObject({ input: {}, output: expected });
      for (const secret of SECRETS) {
        expect(JSON.stringify(projected)).not.toContain(secret);
      }
    }
  });
});
