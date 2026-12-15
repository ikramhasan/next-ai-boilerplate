import { describe, expect, it } from "vitest";
import {
  composioErrorBodySchema,
  connectedAccountsPageSchema,
  executeMetaResponseSchema,
  linkCreatedSchema,
  manageConnectionsDataSchema,
  parseCatalogue,
  searchToolsDataSchema,
  sessionCreatedSchema,
  toolMetadataSchema,
} from "./composio-schemas";
import samples from "./fixtures/composio-samples.json";
import { MOCK_CATALOGUE } from "./mock-catalogue";
import { authKindOf, logoUrlOf } from "./toolkit-rules";

/*
 * The parsers against responses cut from the live API
 * (`fixtures/composio-samples.json`, 2026-12-14).
 */

describe("catalogue items", () => {
  it("parses live items and classifies them", () => {
    const { items, rejected } = parseCatalogue(samples.catalogueItems);
    expect(rejected).toBe(0);
    expect(
      items.map((item) => [item.slug, authKindOf(item), logoUrlOf(item.logo)]),
    ).toEqual([
      ["gmail", "managed", "https://logos.composio.dev/api/gmail"],
      [
        "0xarchive_mcp",
        "credentials",
        "https://logos.composio.dev/api/0xarchive_mcp",
      ],
      ["bitwarden", "unavailable", "https://logos.composio.dev/api/bitwarden"],
      ["composio", "none", "https://logos.composio.dev/api/composio"],
      ["twitter", "unavailable", "https://logos.composio.dev/api/twitter"],
      [
        "perplexityai",
        "credentials",
        "https://logos.composio.dev/api/perplexityai",
      ],
      ["flutterwave", "credentials", null],
    ]);
    expect(items[0]).toMatchObject({
      name: "Gmail",
      categories: ["email"],
      toolsCount: 61,
    });
    expect(items[0]?.description).toMatch(/^Gmail is Google’s email service/);
  });

  it("skips unreadable items and keeps the first of a repeated slug", () => {
    const [gmail] = samples.catalogueItems;
    const { items, rejected } = parseCatalogue([
      gmail,
      { slug: "", name: "No slug" },
      { name: "Missing slug" },
      "not an object",
      { ...gmail, name: "Gmail again" },
      { slug: "bare", name: "Bare", meta: null },
    ]);
    expect(rejected).toBe(3);
    expect(items.map((item) => [item.slug, item.name])).toEqual([
      ["gmail", "Gmail"],
      ["bare", "Bare"],
    ]);
    expect(items[1]).toMatchObject({
      description: "",
      logo: null,
      categories: [],
      toolsCount: 0,
      authSchemes: [],
      noAuth: false,
    });
  });

  it("ignores `deprecated`, which live toolkits carry as an object", () => {
    const { items } = parseCatalogue([
      { ...samples.catalogueItems[0], deprecated: { toolkitId: "x" } },
    ]);
    expect(items).toHaveLength(1);
  });

  it("reads the whole mock catalogue", () => {
    const { items, rejected } = parseCatalogue(MOCK_CATALOGUE);
    expect(rejected).toBe(0);
    expect(new Set(items.map(authKindOf))).toEqual(
      new Set(["managed", "credentials", "none", "unavailable"]),
    );
  });
});

describe("tool router", () => {
  it("parses a created session", () => {
    expect(sessionCreatedSchema.parse(samples.session)).toEqual({
      session_id: "trs_fixture",
      tool_router_tools: [
        "COMPOSIO_MULTI_EXECUTE_TOOL",
        "COMPOSIO_SEARCH_TOOLS",
        "COMPOSIO_GET_TOOL_SCHEMAS",
        "COMPOSIO_MANAGE_CONNECTIONS",
      ],
    });
  });

  it("parses a search result", () => {
    const response = executeMetaResponseSchema.parse(samples.searchTools);
    expect(response.result_type).toBe("completed");
    const data = searchToolsDataSchema.parse(response.data);
    expect(data.results[0]?.primary_tool_slugs).toEqual([
      "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
    ]);
    expect(data.toolkit_connection_statuses).toEqual([
      expect.objectContaining({
        toolkit: "googledocs",
        has_active_connection: false,
      }),
    ]);
  });

  it("parses a manage-connections result", () => {
    const response = executeMetaResponseSchema.parse(samples.manageConnections);
    const data = manageConnectionsDataSchema.parse(response.data);
    expect(
      Object.values(data.results).map((result) => [
        result.toolkit,
        result.status,
      ]),
    ).toEqual([
      ["googledocs", "initiated"],
      ["hackernews", "active"],
      ["airtable", "initiated"],
      ["nonexistent_toolkit_xyz", "failed"],
    ]);
    expect(data.results.googledocs?.redirect_url).toMatch(
      /^https:\/\/connect\.composio\.dev\/link\//,
    );
  });

  it("reads `result_type`, not `error`, and the error as text", () => {
    expect(
      executeMetaResponseSchema.parse({
        result_type: "failed",
        data: null,
        error: null,
      }),
    ).toMatchObject({ result_type: "failed", error: null });
    expect(
      executeMetaResponseSchema.parse({
        result_type: "blocked",
        data: {},
        error: { message: "Blocked by policy", code: 1 },
      }).error,
    ).toBe("Blocked by policy");
    expect(
      executeMetaResponseSchema.safeParse({ result_type: "maybe", data: {} })
        .success,
    ).toBe(false);
  });

  it("parses a link and Composio's error envelope", () => {
    expect(linkCreatedSchema.parse(samples.link)).toEqual({
      redirect_url: "https://connect.composio.dev/link/lk_fixture",
      connected_account_id: "ca_fixture",
    });
    expect(
      composioErrorBodySchema.parse(samples.noManagedAuthError).error.slug,
    ).toBe("ToolRouterV2_NoManagedAuth");
    expect(
      composioErrorBodySchema.parse(samples.unknownToolError).error.message,
    ).toBe("Tool GMAIL_NOPE not found");
  });
});

describe("accounts and tools", () => {
  it("parses connected accounts", () => {
    const page = connectedAccountsPageSchema.parse(samples.accounts);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toEqual({
      id: expect.stringMatching(/^ca_/),
      user_id: "contract-test-user",
      status: "INITIATED",
      toolkit: { slug: "apollo" },
      created_at: "2026-12-14T22:27:54.847Z",
    });
  });

  it("parses tool metadata", () => {
    expect(toolMetadataSchema.parse(samples.tool)).toEqual({
      slug: "COMPOSIO_GET_TOOL_SCHEMAS",
      name: "get_tool_schemas",
      tags: ["readOnlyHint"],
      toolkit: { slug: "COMPOSIO" },
    });
  });
});
