import { and, eq, inArray, sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat } from "@/db/schema/chat";
import {
  connectionSession,
  connectionTool,
  connectionToolkit,
  userSetting,
} from "@/db/schema/connection";
import {
  disconnectToolkit,
  listUserConnections,
  userOwnsAccount,
} from "@/lib/connections/accounts";
import {
  ensureCatalogue,
  getToolkit,
  listToolkits,
  syncCatalogue,
} from "@/lib/connections/catalogue";
import { multiExecuteDataSchema } from "@/lib/connections/composio-schemas";
import {
  connectionsEnabled,
  connectionsMocked,
} from "@/lib/connections/config";
import {
  ConnectionNotFoundError,
  MetaToolError,
  ToolkitNotConnectableError,
} from "@/lib/connections/errors";
import { createConnectLink } from "@/lib/connections/links";
import {
  completeMockLink,
  mockConnections,
  mockLinkToolkit,
} from "@/lib/connections/mock-backend";
import { MOCK_CATALOGUE } from "@/lib/connections/mock-catalogue";
import {
  getToolPermissionMode,
  setToolPermissionMode,
} from "@/lib/connections/permission";
import {
  getAccountSessionId,
  getChatSessionId,
} from "@/lib/connections/sessions";
import { classifyTools, executeMetaTool } from "@/lib/connections/tools";
import type { ConnectionSource } from "@/lib/connections/types";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * `asComposio` makes the library read and write the real backend's rows
 * (`source = 'composio'`) while calls still go to the in-process mock: no
 * test ever reaches Composio, and storage isolation is what is tested.
 */
const sourceOverride = vi.hoisted(() => ({
  value: null as ConnectionSource | null,
}));
vi.mock("@/lib/connections/config", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/connections/config")>();
  return {
    ...actual,
    connectionsSource: () => sourceOverride.value ?? actual.connectionsSource(),
  };
});

async function asComposio<T>(run: () => Promise<T>): Promise<T> {
  sourceOverride.value = "composio";
  try {
    return await run();
  } finally {
    sourceOverride.value = null;
  }
}

const MOCK_ROWS = eq(connectionToolkit.source, "mock");

/*
 * The connections library against the real database and the mock
 * Composio (forced by vitest.integration.config.mts): the catalogue sync
 * and its safety net, search and paging, session races, that no user can
 * reach another user's chat session or connected accounts, and that the
 * mock's rows and real Composio's never mix (the development database
 * holds the real catalogue; these tests touch only `source = 'mock'` rows
 * and a few marked ones of their own).
 */

const userIds: string[] = [];
/** A slug in both backends' catalogues, written by the isolation tests. */
const SHARED_SLUG = "zz_isolation_shared";
/** A slug only the mock's catalogue has. */
const MOCK_ONLY_SLUG = "zz_isolation_mock_only";
const TEST_TOOL_SLUGS = [
  "GMAIL_SEND_EMAIL",
  "GMAIL_FETCH_EMAILS",
  "GOOGLEDOCS_SEARCH_DOCUMENTS",
  "GITHUB_DELETE_A_REPOSITORY",
];

async function createUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return row.id;
}

async function createChat(userId: string): Promise<string> {
  const [row] = await db
    .insert(chat)
    .values({ userId, modelId: "claude-opus-5-5", effort: "medium" })
    .returning({ id: chat.id });
  if (!row) {
    throw new Error("no chat");
  }
  return row.id;
}

async function catalogueSlugs() {
  const rows = await db
    .select({ slug: connectionToolkit.slug })
    .from(connectionToolkit)
    .where(MOCK_ROWS)
    .orderBy(connectionToolkit.usageRank);
  return rows.map((row) => row.slug);
}

beforeAll(async () => {
  expect(connectionsMocked()).toBe(true);
  expect(connectionsEnabled()).toBe(true);
});

beforeEach(() => {
  mockConnections.reset();
});

afterAll(async () => {
  await db
    .delete(connectionTool)
    .where(
      inArray(connectionTool.slug, [...TEST_TOOL_SLUGS, "NOT_A_TOOL_AT_ALL"]),
    );
  // The mock's catalogue (edited by these tests) and the marked rows; the
  // next mock user syncs a fresh one. Composio's rows are never touched.
  await db.delete(connectionToolkit).where(MOCK_ROWS);
  await db
    .delete(connectionToolkit)
    .where(inArray(connectionToolkit.slug, [SHARED_SLUG, MOCK_ONLY_SLUG]));
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("catalogue sync", () => {
  beforeEach(async () => {
    await db.delete(connectionToolkit).where(MOCK_ROWS);
  });

  it("stores every toolkit with its auth kind, logo and usage rank", async () => {
    expect(await syncCatalogue()).toEqual({
      upserted: MOCK_CATALOGUE.length,
      removed: 0,
    });
    expect(await catalogueSlugs()).toEqual(
      MOCK_CATALOGUE.map((item) => item.slug),
    );
    expect(await getToolkit("gmail")).toMatchObject({
      name: "Gmail",
      authKind: "managed",
      logoUrl: "https://logos.composio.dev/api/gmail",
      categories: ["email"],
      toolsCount: 61,
    });
    expect(await getToolkit("hackernews")).toMatchObject({ authKind: "none" });
    expect(await getToolkit("apollo")).toMatchObject({
      authKind: "credentials",
    });
    expect(await getToolkit("commerce_layer")).toMatchObject({
      authKind: "unavailable",
    });
    expect(await getToolkit("foreign_logo")).toMatchObject({ logoUrl: null });
    expect(await getToolkit("no_logo")).toMatchObject({ logoUrl: null });
    expect(await getToolkit("nope")).toBeNull();
  });

  it("updates rows and removes toolkits Composio dropped", async () => {
    await syncCatalogue();
    const [first, ...rest] = MOCK_CATALOGUE;
    // Composio renamed the first toolkit, reordered, and dropped one.
    mockConnections.setCatalogue([
      ...rest.slice(0, -1),
      { ...first, name: "Gmail (renamed)" },
    ]);
    expect(await syncCatalogue()).toEqual({
      upserted: MOCK_CATALOGUE.length - 1,
      removed: 1,
    });
    const gmail = await getToolkit("gmail");
    expect(gmail?.name).toBe("Gmail (renamed)");
    const slugs = await catalogueSlugs();
    expect(slugs.at(-1)).toBe("gmail");
    expect(slugs).not.toContain(MOCK_CATALOGUE.at(-1)?.slug);
  });

  it("leaves the catalogue intact when a fetch fails half-way", async () => {
    await syncCatalogue();
    mockConnections.setCatalogueFailure(new Error("page 2: 502"));
    await expect(syncCatalogue()).rejects.toThrow("page 2: 502");
    expect(await catalogueSlugs()).toEqual(
      MOCK_CATALOGUE.map((item) => item.slug),
    );
  });

  it("deletes nothing when Composio returns suspiciously few toolkits", async () => {
    await syncCatalogue();
    mockConnections.setCatalogue(MOCK_CATALOGUE.slice(0, 3));
    expect(await syncCatalogue()).toEqual({ upserted: 3, removed: 0 });
    expect(await catalogueSlugs()).toHaveLength(MOCK_CATALOGUE.length);
    mockConnections.setCatalogue([]);
    await expect(syncCatalogue()).rejects.toThrow(/empty catalogue/);
    expect(await catalogueSlugs()).toHaveLength(MOCK_CATALOGUE.length);
  });

  it("syncs once when several callers find it empty", async () => {
    await Promise.all(Array.from({ length: 5 }, () => ensureCatalogue()));
    expect(await catalogueSlugs()).toHaveLength(MOCK_CATALOGUE.length);
    // Already there: no fetch at all.
    mockConnections.setCatalogueFailure(new Error("must not fetch"));
    await ensureCatalogue();
    mockConnections.setCatalogueFailure(null);
  });
});

describe("listToolkits", () => {
  let owner: string;

  beforeAll(async () => {
    await db.delete(connectionToolkit).where(MOCK_ROWS);
    await syncCatalogue();
    owner = await createUser("catalogue");
  });

  it("lists connectable toolkits by usage, never unavailable ones", async () => {
    const result = await listToolkits({ userId: owner, pageSize: 100 });
    const slugs = result.items.map((item) => item.slug);
    expect(slugs[0]).toBe("gmail");
    expect(slugs).not.toContain("commerce_layer");
    expect(slugs).not.toContain("salesforce_custom");
    expect(result.total).toBe(MOCK_CATALOGUE.length - 2);
    expect(result).toMatchObject({ page: 1, pageCount: 1 });
    expect(result.items.find((item) => item.slug === "hackernews")).toEqual(
      expect.objectContaining({ status: "ready", authKind: "none" }),
    );
    expect(result.items[0]).toEqual({
      slug: "gmail",
      name: "Gmail",
      description: expect.stringMatching(/^Gmail is/),
      logoUrl: "https://logos.composio.dev/api/gmail",
      authKind: "managed",
      categories: ["email"],
      status: "not-connected",
      connectedAt: null,
    });
  });

  it("pages and clamps the page", async () => {
    const total = MOCK_CATALOGUE.length - 2;
    const second = await listToolkits({ userId: owner, pageSize: 5, page: 2 });
    expect(second).toMatchObject({
      page: 2,
      total,
      pageCount: Math.ceil(total / 5),
    });
    expect(second.items).toHaveLength(5);
    const beyond = await listToolkits({
      userId: owner,
      pageSize: 5,
      page: 999,
    });
    expect(beyond.page).toBe(beyond.pageCount);
    expect(beyond.items.length).toBeGreaterThan(0);
    const before = await listToolkits({ userId: owner, pageSize: 5, page: -1 });
    expect(before.page).toBe(1);
  });

  it("searches name, slug and description, name matches first", async () => {
    const google = await listToolkits({ userId: owner, query: "  GOOGLE " });
    const slugs = google.items.map((item) => item.slug);
    // Name matches by usage, then the description-only match (Gmail's
    // description mentions Google).
    expect(slugs).toEqual([
      "googledocs",
      "googlecalendar",
      "googlesheets",
      "googledrive",
      "gmail",
    ]);
    const bySlug = await listToolkits({ userId: owner, query: "_21risk" });
    expect(bySlug.items.map((item) => item.slug)).toEqual(["_21risk_mcp"]);
    const nonLatin = await listToolkits({ userId: owner, query: "チャット" });
    expect(nonLatin.items.map((item) => item.slug)).toEqual(["chatwork"]);
  });

  it("takes % and _ literally", async () => {
    expect((await listToolkits({ userId: owner, query: "%" })).total).toBe(0);
    // `_` would match any single character as a wildcard.
    const underscore = await listToolkits({ userId: owner, query: "_" });
    expect(underscore.items.every((item) => /_/.test(item.slug))).toBe(true);
  });

  it("marks and filters the user's connected toolkits", async () => {
    const other = await createUser("catalogue-other");
    mockConnections.addAccount({ userId: owner, toolkit: "slack" });
    // Connected before it became unavailable: still listed.
    mockConnections.addAccount({ userId: owner, toolkit: "commerce_layer" });
    mockConnections.addAccount({
      userId: owner,
      toolkit: "notion",
      status: "INITIATED",
    });
    mockConnections.addAccount({ userId: other, toolkit: "github" });
    // Listed under the owner by Composio, but someone else's account.
    mockConnections.addAccount({
      userId: other,
      toolkit: "linear",
      listedUnder: owner,
    });

    const connected = await listToolkits({
      userId: owner,
      filter: "connected",
    });
    expect(connected.items.map((item) => [item.slug, item.status])).toEqual([
      ["slack", "connected"],
      ["commerce_layer", "connected"],
    ]);
    expect(connected.items[0]?.connectedAt).toEqual(expect.any(String));
    expect(connected.total).toBe(2);
    const all = await listToolkits({ userId: owner, pageSize: 100 });
    expect(all.total).toBe(MOCK_CATALOGUE.length - 1);

    const searched = await listToolkits({
      userId: owner,
      filter: "connected",
      query: "gmail",
    });
    expect(searched.items).toEqual([]);

    const none = await listToolkits({ userId: other, filter: "connected" });
    expect(none.items.map((item) => item.slug)).toEqual(["github"]);
  });
});

describe("sessions", () => {
  it("creates one session per chat however many callers race", async () => {
    const owner = await createUser("session-race");
    const chatId = await createChat(owner);
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => getChatSessionId(owner, chatId)),
    );
    expect(new Set(ids).size).toBe(1);
    const rows = await db
      .select()
      .from(connectionSession)
      .where(eq(connectionSession.chatId, chatId));
    expect(rows).toHaveLength(1);
    // The losers' Composio sessions were deleted again.
    expect(mockConnections.sessionCount()).toBe(1);
    expect(await getChatSessionId(owner, chatId)).toBe(ids[0]);
  });

  it("keeps one account session per user, apart from chat sessions", async () => {
    const owner = await createUser("session-account");
    const chatId = await createChat(owner);
    const [first, second] = await Promise.all([
      getAccountSessionId(owner),
      getAccountSessionId(owner),
    ]);
    expect(first).toBe(second);
    expect(await getChatSessionId(owner, chatId)).not.toBe(first);
  });

  it("treats someone else's chat like a missing one", async () => {
    const owner = await createUser("session-owner");
    const intruder = await createUser("session-intruder");
    const chatId = await createChat(owner);
    await expect(getChatSessionId(intruder, chatId)).rejects.toBeInstanceOf(
      ConnectionNotFoundError,
    );
    await expect(
      getChatSessionId(intruder, crypto.randomUUID()),
    ).rejects.toBeInstanceOf(ConnectionNotFoundError);
    await expect(
      getChatSessionId(intruder, "not-a-uuid"),
    ).rejects.toBeInstanceOf(ConnectionNotFoundError);
    const rows = await db
      .select()
      .from(connectionSession)
      .where(eq(connectionSession.userId, intruder));
    expect(rows).toEqual([]);
    await expect(
      executeMetaTool({ userId: intruder, chatId }, "COMPOSIO_SEARCH_TOOLS", {
        queries: [{ use_case: "read my email" }],
      }),
    ).rejects.toBeInstanceOf(ConnectionNotFoundError);
  });
});

describe("accounts", () => {
  it("never reports or deletes another user's account", async () => {
    const owner = await createUser("accounts-owner");
    const other = await createUser("accounts-other");
    const mine = mockConnections.addAccount({
      userId: owner,
      toolkit: "gmail",
    });
    const theirs = mockConnections.addAccount({
      userId: other,
      toolkit: "gmail",
    });
    // Composio lists it for the owner, but it belongs to `other`.
    const smuggled = mockConnections.addAccount({
      userId: other,
      toolkit: "gmail",
      listedUnder: owner,
    });

    expect(await userOwnsAccount(owner, mine)).toBe(true);
    expect(await userOwnsAccount(owner, theirs)).toBe(false);
    expect(await userOwnsAccount(owner, smuggled)).toBe(false);
    expect(await userOwnsAccount(owner, "")).toBe(false);
    expect((await listUserConnections(owner)).map((item) => item.id)).toEqual([
      mine,
    ]);

    expect(await disconnectToolkit(owner, "gmail")).toBe(1);
    expect(mockConnections.hasAccount(mine)).toBe(false);
    expect(mockConnections.hasAccount(theirs)).toBe(true);
    expect(mockConnections.hasAccount(smuggled)).toBe(true);
    expect(await disconnectToolkit(owner, "gmail")).toBe(0);
  });
});

describe("connect links", () => {
  beforeAll(async () => {
    await ensureCatalogue();
  });

  it("connects through the mock flow and lands on the callback", async () => {
    const owner = await createUser("links");
    const { redirectUrl } = await createConnectLink(owner, "gmail", {
      returnTo: "/chat/123?x=1",
    });
    const token = new URL(redirectUrl, "http://n.invalid").searchParams.get(
      "token",
    );
    expect(redirectUrl).toMatch(/^\/connections\/mock-authorize\?token=/);
    expect(mockLinkToolkit(token ?? "", owner)).toBe("gmail");
    expect(mockLinkToolkit(token ?? "", crypto.randomUUID())).toBeNull();
    expect(() =>
      completeMockLink(token ?? "", { userId: crypto.randomUUID() }),
    ).toThrow();
    const callback = new URL(completeMockLink(token ?? "", { userId: owner }));
    expect(callback.pathname).toBe("/connections/callback");
    expect(callback.searchParams.get("toolkit")).toBe("gmail");
    expect(callback.searchParams.get("return")).toBe("/chat/123?x=1");
    expect(callback.searchParams.get("status")).toBe("success");
    const accountId = callback.searchParams.get("connected_account_id") ?? "";
    expect(await userOwnsAccount(owner, accountId)).toBe(true);
    // A link works once.
    expect(() => completeMockLink(token ?? "", { userId: owner })).toThrow();

    const listed = await listToolkits({ userId: owner, filter: "connected" });
    expect(listed.items.map((item) => item.slug)).toEqual(["gmail"]);
  });

  it("drops an unsafe return path", async () => {
    const owner = await createUser("links-return");
    for (const returnTo of [
      "https://evil.example",
      "//evil.example",
      "/api/x",
    ]) {
      const { redirectUrl } = await createConnectLink(owner, "slack", {
        returnTo,
      });
      const token =
        new URL(redirectUrl, "http://n.invalid").searchParams.get("token") ??
        "";
      const callback = new URL(completeMockLink(token, { userId: owner }));
      expect(callback.searchParams.has("return")).toBe(false);
    }
  });

  it("refuses toolkits that cannot be connected", async () => {
    const owner = await createUser("links-refused");
    for (const [slug, reason] of [
      ["commerce_layer", "no-managed-auth"],
      ["hackernews", "no-auth"],
      ["does_not_exist", "unknown"],
    ] as const) {
      const failure = await createConnectLink(owner, slug).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(ToolkitNotConnectableError);
      expect((failure as ToolkitNotConnectableError).reason).toBe(reason);
    }
  });

  it("marks a toolkit unavailable when Composio refuses it", async () => {
    const owner = await createUser("links-mark");
    // Our catalogue says connectable; Composio (the mock) now disagrees.
    await db
      .update(connectionToolkit)
      .set({ authKind: "managed" })
      .where(and(MOCK_ROWS, eq(connectionToolkit.slug, "salesforce_custom")));
    await expect(
      createConnectLink(owner, "salesforce_custom"),
    ).rejects.toBeInstanceOf(ToolkitNotConnectableError);
    expect(await getToolkit("salesforce_custom")).toMatchObject({
      authKind: "unavailable",
    });
  });
});

describe("meta tools", () => {
  it("runs search, manage and multi-execute for the chat's owner", async () => {
    await ensureCatalogue();
    const owner = await createUser("meta");
    const chatId = await createChat(owner);
    const context = { userId: owner, chatId };

    const search = (await executeMetaTool(context, "COMPOSIO_SEARCH_TOOLS", {
      queries: [{ use_case: "send an email to my team" }],
      session: { generate_id: true },
    })) as {
      toolkit_connection_statuses: { has_active_connection: boolean }[];
    };
    expect(search.toolkit_connection_statuses).toEqual([
      expect.objectContaining({
        toolkit: "gmail",
        has_active_connection: false,
      }),
    ]);

    const manage = (await executeMetaTool(
      context,
      "COMPOSIO_MANAGE_CONNECTIONS",
      { toolkits: ["gmail", "hackernews"] },
    )) as {
      results: Record<string, { status: string; redirect_url?: string }>;
    };
    expect(manage.results.gmail?.status).toBe("initiated");
    expect(manage.results.gmail?.redirect_url).toMatch(
      /^\/connections\/mock-authorize\?token=/,
    );
    expect(manage.results.hackernews?.status).toBe("active");

    const blocked = (await executeMetaTool(
      context,
      "COMPOSIO_MULTI_EXECUTE_TOOL",
      { tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: {} }] },
    )) as { error_count: number };
    expect(blocked.error_count).toBe(1);
    expect(multiExecuteDataSchema.parse(blocked).results).toHaveLength(1);

    mockConnections.addAccount({ userId: owner, toolkit: "gmail" });
    const sent = (await executeMetaTool(
      context,
      "COMPOSIO_MULTI_EXECUTE_TOOL",
      {
        tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: {} }],
      },
    )) as { success_count: number };
    expect(sent.success_count).toBe(1);
  });

  it("throws Composio's message when a call does not complete", async () => {
    const owner = await createUser("meta-failed");
    const chatId = await createChat(owner);
    await expect(
      executeMetaTool(
        { userId: owner, chatId },
        "COMPOSIO_NOT_A_META_TOOL" as "COMPOSIO_SEARCH_TOOLS",
        {},
      ),
    ).rejects.toThrow(MetaToolError);
  });
});

describe("classifyTools", () => {
  beforeAll(async () => {
    await db
      .delete(connectionTool)
      .where(inArray(connectionTool.slug, TEST_TOOL_SLUGS));
  });

  it("classifies reads and writes and caches them", async () => {
    const first = await classifyTools([
      "GMAIL_SEND_EMAIL",
      "GMAIL_FETCH_EMAILS",
      "GMAIL_SEND_EMAIL",
      "NOT_A_TOOL_AT_ALL",
    ]);
    expect(first).toEqual([
      {
        slug: "GMAIL_SEND_EMAIL",
        name: "Send Email",
        toolkitSlug: "gmail",
        readOnly: false,
      },
      {
        slug: "GMAIL_FETCH_EMAILS",
        name: "Fetch Emails",
        toolkitSlug: "gmail",
        readOnly: true,
      },
      {
        slug: "NOT_A_TOOL_AT_ALL",
        name: "A tool at all",
        toolkitSlug: "not",
        readOnly: false,
      },
    ]);
    expect(mockConnections.toolLookups()).toBe(3);

    // Cached: no lookups, unknown tools are asked again.
    const second = await classifyTools([
      "GMAIL_FETCH_EMAILS",
      "GMAIL_SEND_EMAIL",
      "NOT_A_TOOL_AT_ALL",
    ]);
    expect(second.map((tool) => tool.readOnly)).toEqual([true, false, false]);
    expect(mockConnections.toolLookups()).toBe(4);

    // Past the TTL it is looked up again.
    await db
      .update(connectionTool)
      .set({ fetchedAt: sql`now() - interval '8 days'` })
      .where(
        and(
          eq(connectionTool.source, "mock"),
          eq(connectionTool.slug, "GMAIL_FETCH_EMAILS"),
        ),
      );
    await classifyTools(["GMAIL_FETCH_EMAILS"]);
    expect(mockConnections.toolLookups()).toBe(5);
    expect(await classifyTools([])).toEqual([]);
  });
});

describe("tool permission mode", () => {
  it("defaults to ask and remembers a change", async () => {
    const owner = await createUser("permission");
    expect(await getToolPermissionMode(owner)).toBe("ask");
    await setToolPermissionMode(owner, "bypass");
    expect(await getToolPermissionMode(owner)).toBe("bypass");
    await setToolPermissionMode(owner, "ask");
    expect(await getToolPermissionMode(owner)).toBe("ask");
    const rows = await db
      .select()
      .from(userSetting)
      .where(eq(userSetting.userId, owner));
    expect(rows).toHaveLength(1);
  });
});

describe("the provider's own toolkits", () => {
  it("never lists or finds them", async () => {
    await db.delete(connectionToolkit).where(MOCK_ROWS);
    const [first] = MOCK_CATALOGUE;
    mockConnections.setCatalogue([
      { ...first, slug: "composio", name: "Composio" },
      { ...first, slug: "composio_search", name: "Composio Search" },
      {
        ...first,
        slug: "composiolike",
        name: "Composiolike",
        description: "Works with Composio.",
      },
      ...MOCK_CATALOGUE,
    ]);
    await syncCatalogue();
    const owner = await createUser("provider-toolkits");
    const listed = await listToolkits({ userId: owner, pageSize: 100 });
    const slugs = listed.items.map((item) => item.slug);
    expect(slugs).not.toContain("composio");
    expect(slugs).not.toContain("composio_search");
    // Only the provider's own slugs: a third-party app that mentions it stays.
    expect(slugs).toContain("composiolike");
    const searched = await listToolkits({ userId: owner, query: "composio" });
    expect(searched.items.map((item) => item.slug)).toEqual(["composiolike"]);
    expect(await getToolkit("composio")).toBeNull();
    expect(await getToolkit("composio_search")).toBeNull();
    expect(await getToolkit("composiolike")).not.toBeNull();
    // Stored (the sync keeps the provider's copy whole), just never shown.
    expect(await catalogueSlugs()).toContain("composio");
    await db.delete(connectionToolkit).where(MOCK_ROWS);
  });
});

describe("mock and Composio rows never mix", () => {
  const sharedItem = (name: string) => ({
    ...MOCK_CATALOGUE[0],
    slug: SHARED_SLUG,
    name,
  });

  beforeEach(async () => {
    await db.delete(connectionToolkit).where(MOCK_ROWS);
    await db
      .delete(connectionToolkit)
      .where(eq(connectionToolkit.slug, SHARED_SLUG));
    await db.insert(connectionToolkit).values({
      source: "composio",
      slug: SHARED_SLUG,
      name: "Real app",
      description: "",
      authKind: "managed",
      usageRank: 0,
    });
  });

  async function composioRow() {
    const [row] = await db
      .select()
      .from(connectionToolkit)
      .where(
        and(
          eq(connectionToolkit.source, "composio"),
          eq(connectionToolkit.slug, SHARED_SLUG),
        ),
      );
    return row;
  }

  it("a mock sync writes and deletes only the mock's catalogue", async () => {
    const realBefore = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(connectionToolkit)
      .where(eq(connectionToolkit.source, "composio"));
    mockConnections.setCatalogue([sharedItem("Mock app"), ...MOCK_CATALOGUE]);
    await syncCatalogue();
    expect(await getToolkit(SHARED_SLUG)).toMatchObject({ name: "Mock app" });
    expect((await composioRow())?.name).toBe("Real app");

    // Composio's rows are not the mock's to remove, however many it drops.
    mockConnections.setCatalogue(MOCK_CATALOGUE);
    expect((await syncCatalogue()).removed).toBe(1);
    expect(await getToolkit(SHARED_SLUG)).toBeNull();
    expect((await composioRow())?.name).toBe("Real app");
    const realAfter = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(connectionToolkit)
      .where(eq(connectionToolkit.source, "composio"));
    expect(realAfter).toEqual(realBefore);
  });

  it("the real backend never reads the mock's catalogue", async () => {
    mockConnections.setCatalogue([
      sharedItem("Mock app"),
      { ...MOCK_CATALOGUE[0], slug: MOCK_ONLY_SLUG, name: "Mock only" },
      ...MOCK_CATALOGUE,
    ]);
    await syncCatalogue();
    expect(await asComposio(() => getToolkit(SHARED_SLUG))).toMatchObject({
      name: "Real app",
    });
    expect(await getToolkit(MOCK_ONLY_SLUG)).not.toBeNull();
    expect(await asComposio(() => getToolkit(MOCK_ONLY_SLUG))).toBeNull();

    // A sync by the real backend leaves the mock's rows alone. It serves
    // only the marked toolkit, so it can rewrite no real row (and the
    // keep-ratio stops it deleting any in a database holding the real
    // catalogue).
    const mockBefore = await catalogueSlugs();
    mockConnections.setCatalogue([sharedItem("Real app, synced")]);
    await asComposio(() => syncCatalogue());
    expect((await composioRow())?.name).toBe("Real app, synced");
    expect(await catalogueSlugs()).toEqual(mockBefore);
    expect(await getToolkit(SHARED_SLUG)).toMatchObject({ name: "Mock app" });
  });

  it("never hands one backend's session to the other", async () => {
    const owner = await createUser("isolation-session");
    const chatId = await createChat(owner);
    const mockSession = await getChatSessionId(owner, chatId);
    expect(mockSession).toMatch(/^trs_mock/);
    const realSession = await asComposio(() => getChatSessionId(owner, chatId));
    expect(realSession).not.toBe(mockSession);
    expect(await getChatSessionId(owner, chatId)).toBe(mockSession);
    expect(await asComposio(() => getChatSessionId(owner, chatId))).toBe(
      realSession,
    );

    // A session stored by the real backend is never sent to the mock.
    const other = await createUser("isolation-session-real");
    await db.insert(connectionSession).values({
      userId: other,
      chatId: null,
      source: "composio",
      composioSessionId: "trs_real_session",
    });
    expect(await getAccountSessionId(other)).not.toBe("trs_real_session");
    expect(await asComposio(() => getAccountSessionId(other))).toBe(
      "trs_real_session",
    );
    const rows = await db
      .select({ source: connectionSession.source })
      .from(connectionSession)
      .where(eq(connectionSession.userId, other));
    expect(rows.map((row) => row.source).sort()).toEqual(["composio", "mock"]);
  });

  it("never lets a mock classification decide a real write", async () => {
    await db
      .delete(connectionTool)
      .where(inArray(connectionTool.slug, TEST_TOOL_SLUGS));
    // A mock row calling a write read-only, as a scripted mock might.
    await db.insert(connectionTool).values({
      source: "mock",
      slug: "GMAIL_SEND_EMAIL",
      toolkitSlug: "gmail",
      name: "Send Email",
      readOnly: true,
    });
    expect((await classifyTools(["GMAIL_SEND_EMAIL"]))[0]?.readOnly).toBe(true);
    const lookups = mockConnections.toolLookups();
    const [real] = await asComposio(() => classifyTools(["GMAIL_SEND_EMAIL"]));
    expect(real?.readOnly).toBe(false);
    // Looked up afresh, not taken from the mock's row.
    expect(mockConnections.toolLookups()).toBe(lookups + 1);

    // And the reverse: the real backend's cache is not the mock's.
    await db.insert(connectionTool).values({
      source: "composio",
      slug: "GITHUB_DELETE_A_REPOSITORY",
      toolkitSlug: "github",
      name: "Delete a repository",
      readOnly: true,
    });
    expect(
      (await classifyTools(["GITHUB_DELETE_A_REPOSITORY"]))[0]?.readOnly,
    ).toBe(false);
    const rows = await db
      .select({ source: connectionTool.source })
      .from(connectionTool)
      .where(eq(connectionTool.slug, "GMAIL_SEND_EMAIL"));
    expect(rows.map((row) => row.source).sort()).toEqual(["composio", "mock"]);
  });
});
