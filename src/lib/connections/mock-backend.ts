import "server-only";
import type {
  AccountStatus,
  AppCall,
  ConnectionsBackend,
  CreatedSession,
  ToolMetadata,
} from "./backend";
import {
  type CatalogueItem,
  type ConnectedAccount,
  type ExecuteMetaResponse,
  parseCatalogue,
} from "./composio-schemas";
import { connectionsMocked } from "./config";
import { ConnectionsUpstreamError, ToolkitNotConnectableError } from "./errors";
import { MOCK_CATALOGUE } from "./mock-catalogue";
import { authKindOf } from "./toolkit-rules";
import type { MetaToolSlug } from "./types";

/*
 * A scripted, in-process Composio (COMPOSIO_MOCK=true) for tests, e2e and
 * development without a key. Responses have the shapes of the live
 * samples (search, manage connections; multi-execute and get-schemas are
 * modelled on Composio's documented output). State lives on `globalThis`
 * so dev hot reloads keep connected accounts.
 *
 * Connecting: `createLink` returns `/connections/mock-authorize?token=...`
 * (app-relative) and leaves an INITIATED account, like Composio does; that
 * page calls `completeMockLink(token)`, which makes the account ACTIVE (or
 * FAILED) and returns the callback URL to redirect to, with `status` and
 * `connected_account_id` appended as Composio appends them.
 */

const LINK_TTL_MS = 10 * 60 * 1000;

interface MockAccount {
  id: string;
  /** Whose account it is. */
  userId: string;
  /**
   * The user id Composio files it under for `user_ids=` filtering. Equal
   * to `userId` except in tests of the ownership check.
   */
  listedUnder: string;
  toolkit: string;
  status: AccountStatus;
  createdAt: string;
}

interface MockLink {
  userId: string;
  toolkit: string;
  callbackUrl: string;
  accountId: string;
  expiresAt: number;
}

interface MockState {
  sequence: number;
  sessions: Map<string, { userId: string; callbackUrl: string }>;
  accounts: Map<string, MockAccount>;
  links: Map<string, MockLink>;
  /** Test override of the catalogue (raw Composio items). */
  catalogue: unknown[] | null;
  /** Test override: the next catalogue fetches fail with this. */
  catalogueFailure: Error | null;
  /** Test hook: counts tool metadata lookups. */
  toolLookups: number;
  /** Test hook: the tool slugs multi-execute ran, in order. */
  executed: string[];
  /** The app calls that succeeded, by session: what Composio would bill. */
  calls: Map<string, (AppCall & { at: number })[]>;
  /** Model tokens the sandbox code of a session used. */
  sandboxTokens: Map<string, number>;
  /** Test override: reading the usage fails with this. */
  usageFailure: Error | null;
  /** The failure spares the first page of a log. */
  failLaterPages: boolean;
  /** Test hook: counts log pages asked for. */
  usageReads: number;
}

const globalForMock = globalThis as typeof globalThis & {
  __connectionsMock?: MockState;
};

function freshState(): MockState {
  return {
    sequence: 0,
    sessions: new Map(),
    accounts: new Map(),
    links: new Map(),
    catalogue: null,
    catalogueFailure: null,
    toolLookups: 0,
    executed: [],
    calls: new Map(),
    sandboxTokens: new Map(),
    usageFailure: null,
    failLaterPages: false,
    usageReads: 0,
  };
}

function state(): MockState {
  globalForMock.__connectionsMock ??= freshState();
  return globalForMock.__connectionsMock;
}

function nextId(prefix: string): string {
  const current = state();
  current.sequence += 1;
  return `${prefix}_mock${String(current.sequence).padStart(6, "0")}`;
}

function catalogue(): CatalogueItem[] {
  return parseCatalogue(state().catalogue ?? MOCK_CATALOGUE).items;
}

function findToolkit(slug: string): CatalogueItem | undefined {
  return catalogue().find((item) => item.slug === slug);
}

function logAppCall(sessionId: string, toolkit: string) {
  const calls = state().calls.get(sessionId) ?? [];
  // Random, unlike the other ids: charges keyed on it outlive this process.
  calls.push({
    logId: `log_mock_${crypto.randomUUID()}`,
    toolkit,
    at: Date.now(),
  });
  state().calls.set(sessionId, calls);
}

function sessionOf(sessionId: string) {
  const session = state().sessions.get(sessionId);
  if (!session) {
    throw new ConnectionsUpstreamError(
      `Composio execute tool failed (404): Session ${sessionId} not found`,
      { retryable: false, status: 404 },
    );
  }
  return session;
}

function activeAccount(userId: string, toolkit: string) {
  return [...state().accounts.values()].find(
    (account) =>
      account.userId === userId &&
      account.toolkit === toolkit &&
      account.status === "ACTIVE",
  );
}

function toConnectedAccount(account: MockAccount): ConnectedAccount {
  return {
    id: account.id,
    user_id: account.userId,
    status: account.status,
    toolkit: { slug: account.toolkit },
    created_at: account.createdAt,
  };
}

function mintLink(userId: string, toolkit: string, callbackUrl: string) {
  const accountId = nextId("ca");
  state().accounts.set(accountId, {
    id: accountId,
    userId,
    listedUnder: userId,
    toolkit,
    status: "INITIATED",
    createdAt: new Date().toISOString(),
  });
  const token = crypto.randomUUID();
  state().links.set(token, {
    userId,
    toolkit,
    callbackUrl,
    accountId,
    expiresAt: Date.now() + LINK_TTL_MS,
  });
  return {
    redirectUrl: `/connections/mock-authorize?token=${token}`,
    connectedAccountId: accountId,
  };
}

/** Toolkit slug of a tool slug: `GMAIL_SEND_EMAIL` → `gmail`. */
function toolkitOfTool(toolSlug: string): string {
  const known = catalogue()
    .map((item) => item.slug)
    .filter((slug) => toolSlug.toLowerCase().startsWith(`${slug}_`))
    .sort((a, b) => b.length - a.length);
  return known[0] ?? toolSlug.split("_")[0]?.toLowerCase() ?? "";
}

const MOCK_TOOLS: Record<string, { name: string; readOnly: boolean }> = {
  GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN: {
    name: "Create Document (Markdown)",
    readOnly: false,
  },
  GOOGLEDOCS_SEARCH_DOCUMENTS: { name: "Search Documents", readOnly: true },
  GOOGLEDOCS_GET_DOCUMENT_BY_ID: {
    name: "Get Document By Id",
    readOnly: true,
  },
  GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN: {
    name: "Update Document (Markdown)",
    readOnly: false,
  },
  GMAIL_SEND_EMAIL: { name: "Send Email", readOnly: false },
  GMAIL_FETCH_EMAILS: { name: "Fetch Emails", readOnly: true },
  GMAIL_CREATE_EMAIL_DRAFT: { name: "Create Email Draft", readOnly: false },
  HACKERNEWS_GET_FRONTPAGE: { name: "Get Front Page", readOnly: true },
  GITHUB_DELETE_A_REPOSITORY: {
    name: "Delete a repository",
    readOnly: false,
  },
  SLACK_SEND_MESSAGE: { name: "Send Message", readOnly: false },
};

const SEARCH_PLANS: {
  match: RegExp;
  toolkit: string;
  primary: string[];
  related: string[];
}[] = [
  {
    match: /\b(e-?mail|gmail|inbox)\b/i,
    toolkit: "gmail",
    primary: ["GMAIL_SEND_EMAIL"],
    related: ["GMAIL_FETCH_EMAILS", "GMAIL_CREATE_EMAIL_DRAFT"],
  },
  {
    match: /\b(hacker ?news|hn)\b/i,
    toolkit: "hackernews",
    primary: ["HACKERNEWS_GET_FRONTPAGE"],
    related: [],
  },
  {
    // Google Docs is the default, as in the live sample.
    match: /./,
    toolkit: "googledocs",
    primary: ["GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN"],
    related: [
      "GOOGLEDOCS_SEARCH_DOCUMENTS",
      "GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN",
      "GOOGLEDOCS_GET_DOCUMENT_BY_ID",
    ],
  },
];

function toolSchema(slug: string) {
  return {
    toolkit: toolkitOfTool(slug).toUpperCase(),
    tool_slug: slug,
    description: MOCK_TOOLS[slug]?.name ?? slug,
    input_schema: {
      type: "object",
      properties: { text: { type: "string", description: "Mock input." } },
    },
  };
}

function connectionStatus(userId: string, toolkit: string) {
  const item = findToolkit(toolkit);
  const connected =
    (item !== undefined && authKindOf(item) === "none") ||
    activeAccount(userId, toolkit) !== undefined;
  return {
    toolkit,
    has_active_connection: connected,
    description: item?.description ?? "",
    status_message: connected
      ? `Active connection found for toolkit=${toolkit}.`
      : `No Active connection for toolkit=${toolkit}. You MUST call COMPOSIO_MANAGE_CONNECTIONS (toolkit="${toolkit}") to create a connection BEFORE executing any ${toolkit} tools.`,
  };
}

function searchTools(userId: string, args: Record<string, unknown>) {
  const queries = Array.isArray(args.queries) ? args.queries : [];
  const plans = queries.map((query, index) => {
    const useCase =
      typeof query === "object" &&
      query !== null &&
      "use_case" in query &&
      typeof query.use_case === "string"
        ? query.use_case
        : "";
    const plan =
      SEARCH_PLANS.find((candidate) => candidate.match.test(useCase)) ??
      SEARCH_PLANS[SEARCH_PLANS.length - 1];
    return { index: index + 1, useCase, plan };
  });
  const toolkits = [...new Set(plans.map(({ plan }) => plan?.toolkit ?? ""))];
  const slugs = plans.flatMap(({ plan }) => [
    ...(plan?.primary ?? []),
    ...(plan?.related ?? []),
  ]);
  return {
    results: plans.map(({ index, useCase, plan }) => ({
      index,
      use_case: useCase,
      execution_guidance:
        "IMPORTANT: Follow the recommended plan below. (mock)",
      recommended_plan_steps: [
        `[Required] [Step]: Use ${plan?.primary[0] ?? "the tool"} (mock plan).`,
      ],
      known_pitfalls: [],
      reference_workbench_snippets: [],
      difficulty: "easy",
      primary_tool_slugs: plan?.primary ?? [],
      related_tool_slugs: plan?.related ?? [],
      toolkits: [plan?.toolkit ?? ""],
      plan_id: `plan_${index}`,
      cached_plan_usecase: null,
    })),
    toolkit_connection_statuses: toolkits.map((toolkit) =>
      connectionStatus(userId, toolkit),
    ),
    tool_schemas: Object.fromEntries(
      slugs.map((slug) => [slug, toolSchema(slug)]),
    ),
    time_info: {
      current_time_utc: new Date().toISOString(),
      current_time_utc_epoch_seconds: Math.floor(Date.now() / 1000),
      message: "This is time in UTC timezone.",
    },
    session: {
      id: "mock",
      generate_id: true,
      instructions:
        'REQUIRED: Pass session_id "mock" in ALL subsequent meta tool calls for this workflow.',
    },
    next_steps_guidance: [
      "1) CALL COMPOSIO_MANAGE_CONNECTIONS: Use manage connections to initiate connections for toolkits that are not active",
    ],
    success: true,
    error: null,
  };
}

type ManageResult = {
  toolkit: string;
  status: "initiated" | "active" | "failed";
  redirect_url?: string;
  instruction?: string;
  error_message?: string;
  was_reinitiated: boolean;
};

function manageOne(
  userId: string,
  toolkit: string,
  reinitiate: boolean,
  callbackUrl: string,
): ManageResult {
  const item = findToolkit(toolkit);
  if (!item) {
    return {
      toolkit,
      status: "failed",
      error_message: `Toolkit ${toolkit} not found`,
      was_reinitiated: false,
    };
  }
  const kind = authKindOf(item);
  if (kind === "none") {
    return {
      toolkit,
      status: "active",
      instruction: `${toolkit} does not require authentication`,
      was_reinitiated: false,
    };
  }
  if (kind === "unavailable") {
    return {
      toolkit,
      status: "failed",
      error_message: `No managed auth config available for toolkit ${toolkit}`,
      was_reinitiated: false,
    };
  }
  if (!reinitiate && activeAccount(userId, toolkit)) {
    return {
      toolkit,
      status: "active",
      instruction: `Active connection found for ${toolkit}.`,
      was_reinitiated: false,
    };
  }
  const { redirectUrl } = mintLink(userId, toolkit, callbackUrl);
  return {
    toolkit,
    status: "initiated",
    redirect_url: redirectUrl,
    instruction: `Action required: Share the following authentication link with the user to complete setup for '${toolkit}'.\n\nAuthentication Link (render clickable):\n${redirectUrl}\n\n- The above link expires in 10 minutes.\n`,
    was_reinitiated: reinitiate,
  };
}

function manageConnections(
  userId: string,
  args: Record<string, unknown>,
  callbackUrl: string,
) {
  const toolkits = Array.isArray(args.toolkits)
    ? args.toolkits.filter((value) => typeof value === "string")
    : [];
  const reinitiate = args.reinitiate_all === true;
  const results = Object.fromEntries(
    toolkits.map((toolkit) => [
      toolkit,
      manageOne(userId, toolkit, reinitiate, callbackUrl),
    ]),
  );
  const count = (status: ManageResult["status"]) =>
    Object.values(results).filter((result) => result.status === status).length;
  return {
    message: `Processed ${toolkits.length} toolkits: ${count("active")} active, ${count("initiated")} initiated, ${count("failed")} failed`,
    results,
  };
}

function executeOne(
  { userId, sessionId }: { userId: string; sessionId: string },
  item: unknown,
  index: number,
) {
  const slug =
    typeof item === "object" &&
    item !== null &&
    "tool_slug" in item &&
    typeof item.tool_slug === "string"
      ? item.tool_slug
      : "";
  const toolkit = toolkitOfTool(slug);
  state().executed.push(slug);
  const status = connectionStatus(userId, toolkit);
  if (!status.has_active_connection) {
    const error = `No active connection found for toolkit ${toolkit}.`;
    return {
      tool_slug: slug,
      index,
      response: { successful: false, data: {}, error },
      error,
    };
  }
  logAppCall(sessionId, toolkit);
  return {
    tool_slug: slug,
    index,
    response: {
      successful: true,
      data: { mock: true, tool: slug, message: `${slug} ran (mock).` },
      error: null,
    },
    error: null,
  };
}

function multiExecute(
  session: { userId: string; sessionId: string },
  args: Record<string, unknown>,
) {
  const tools = Array.isArray(args.tools) ? args.tools : [];
  const results = tools.map((item, index) => executeOne(session, item, index));
  const failed = results.filter((result) => result.error !== null).length;
  return {
    results,
    total_count: results.length,
    success_count: results.length - failed,
    error_count: failed,
  };
}

function getToolSchemas(args: Record<string, unknown>) {
  const slugs = Array.isArray(args.tool_slugs)
    ? args.tool_slugs.filter((value) => typeof value === "string")
    : [];
  const known = slugs.filter((slug) => slug in MOCK_TOOLS);
  return {
    tool_schemas: Object.fromEntries(
      known.map((slug) => [slug, toolSchema(slug)]),
    ),
    not_found: slugs.filter((slug) => !(slug in MOCK_TOOLS)),
  };
}

/** The links code that "uploads" a file prints (see `downloadSandboxFile`). */
const MOCK_CHART_LINK = "https://backend.composio.dev/api/v3/sl/mock-chart";
const MOCK_TABLE_LINK = "https://backend.composio.dev/api/v3/sl/mock-table";

/** Log entries a page. */
const MOCK_LOG_PAGE = 10;

/** What the mock counts for one `invoke_llm` in sandbox code. */
const MOCK_LLM_TOKENS = 1000;

/** "Runs" code: its `run_composio_tool("SLUG", …)` and `invoke_llm` count. */
function mockSandboxOutput(
  sessionId: string,
  args: Record<string, unknown>,
): string {
  const code = String(args.code_to_execute ?? args.command ?? "");
  for (const [, slug] of code.matchAll(/run_composio_tool\("([A-Z0-9_]+)"/g)) {
    logAppCall(sessionId, toolkitOfTool(slug ?? ""));
  }
  const prompts = code.split("invoke_llm(").length - 1;
  if (prompts > 0) {
    state().sandboxTokens.set(
      sessionId,
      (state().sandboxTokens.get(sessionId) ?? 0) + prompts * MOCK_LLM_TOKENS,
    );
  }
  if (code.includes("\\0")) {
    return "a\u0000b\ud83d\n";
  }
  if (!code.includes("upload_local_file")) {
    return "42\n";
  }
  return `${code.includes(".csv") ? MOCK_TABLE_LINK : MOCK_CHART_LINK}\n`;
}

const MOCK_CHART = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#fff"/><g fill="#2563eb"><rect x="90" y="190" width="110" height="130"/><rect x="265" y="90" width="110" height="230"/><rect x="440" y="240" width="110" height="80"/></g></svg>`;

function runMeta(
  sessionId: string,
  slug: MetaToolSlug,
  args: Record<string, unknown>,
): ExecuteMetaResponse {
  const { userId, callbackUrl } = sessionOf(sessionId);
  const logId = nextId("log");
  switch (slug) {
    case "COMPOSIO_SEARCH_TOOLS":
      return completed(searchTools(userId, args), logId);
    case "COMPOSIO_MANAGE_CONNECTIONS":
      return completed(manageConnections(userId, args, callbackUrl), logId);
    case "COMPOSIO_MULTI_EXECUTE_TOOL":
      return completed(multiExecute({ userId, sessionId }, args), logId);
    case "COMPOSIO_GET_TOOL_SCHEMAS":
      return completed(getToolSchemas(args), logId);
    case "COMPOSIO_REMOTE_WORKBENCH":
    case "COMPOSIO_REMOTE_BASH_TOOL":
      return completed(
        { results: "", stdout: mockSandboxOutput(sessionId, args), stderr: "" },
        logId,
      );
    default:
      return {
        result_type: "failed",
        data: null,
        error: `Unknown meta tool ${String(slug)}`,
        log_id: logId,
      };
  }
}

function completed(data: unknown, logId: string): ExecuteMetaResponse {
  return { result_type: "completed", data, error: null, log_id: logId };
}

const mockBackend: ConnectionsBackend = {
  async listCatalogue() {
    const failure = state().catalogueFailure;
    if (failure) {
      throw failure;
    }
    return catalogue();
  },

  async createSession(userId, { callbackUrl }): Promise<CreatedSession> {
    // Random: `connection_meter` keeps it past this process.
    const sessionId = `trs_mock_${crypto.randomUUID()}`;
    state().sessions.set(sessionId, { userId, callbackUrl });
    return {
      sessionId,
      tools: [
        "COMPOSIO_MULTI_EXECUTE_TOOL",
        "COMPOSIO_SEARCH_TOOLS",
        "COMPOSIO_GET_TOOL_SCHEMAS",
        "COMPOSIO_MANAGE_CONNECTIONS",
        "COMPOSIO_REMOTE_WORKBENCH",
        "COMPOSIO_REMOTE_BASH_TOOL",
      ],
    };
  },

  async deleteSession(sessionId) {
    state().sessions.delete(sessionId);
  },

  async executeMeta(sessionId, slug, args) {
    return runMeta(sessionId, slug, args);
  },

  async createLink(sessionId, toolkit, callbackUrl) {
    const { userId } = sessionOf(sessionId);
    const item = findToolkit(toolkit);
    if (!item) {
      throw new ConnectionsUpstreamError(
        `Composio create link failed (400): Toolkit ${toolkit} not found`,
        { retryable: false, status: 400 },
      );
    }
    const kind = authKindOf(item);
    if (kind === "none") {
      throw new ToolkitNotConnectableError(toolkit, "no-auth");
    }
    if (kind === "unavailable") {
      throw new ToolkitNotConnectableError(toolkit, "no-managed-auth");
    }
    return mintLink(userId, toolkit, callbackUrl);
  },

  async listAccounts(userId, filter = {}) {
    return [...state().accounts.values()]
      .filter(
        (account) =>
          account.listedUnder === userId &&
          (!filter.toolkits?.length ||
            filter.toolkits.includes(account.toolkit)) &&
          (!filter.statuses?.length ||
            filter.statuses.includes(account.status)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toConnectedAccount);
  },

  async deleteAccount(connectedAccountId) {
    state().accounts.delete(connectedAccountId);
  },

  async downloadSandboxFile(url) {
    if (url === MOCK_TABLE_LINK) {
      return new TextEncoder().encode("month,sales\nJan,42\nFeb,45\n");
    }
    if (url !== MOCK_CHART_LINK) {
      return null;
    }
    const { default: sharp } = await import("sharp");
    return new Uint8Array(
      await sharp(Buffer.from(MOCK_CHART)).png().toBuffer(),
    );
  },

  async getTool(slug): Promise<ToolMetadata | null> {
    state().toolLookups += 1;
    const tool = MOCK_TOOLS[slug];
    if (!tool) {
      return null;
    }
    return {
      slug,
      name: tool.name,
      toolkitSlug: toolkitOfTool(slug),
      tags: tool.readOnly ? ["readOnlyHint"] : ["createHint"],
    };
  },

  async listAppCalls(sessionId, { from, to, cursor }) {
    state().usageReads += 1;
    const failure = state().usageFailure;
    if (failure && (cursor !== undefined || !state().failLaterPages)) {
      throw failure;
    }
    const start = Number(cursor ?? 0);
    const all = (state().calls.get(sessionId) ?? []).filter(
      ({ at }) => at >= from.getTime() && at <= to.getTime(),
    );
    const page = all.slice(start, start + MOCK_LOG_PAGE);
    const last = page.at(-1);
    return {
      calls: page.map(({ logId, toolkit }) => ({ logId, toolkit })),
      readThrough: last ? new Date(last.at) : null,
      cursor: last ? String(start + page.length) : null,
    };
  },

  async sandboxModelTokens(sessionId) {
    return state().sandboxTokens.get(sessionId) ?? 0;
  },
};

export function getMockBackend(): ConnectionsBackend {
  return mockBackend;
}

/**
 * Finish a mock connect link (the `/connections/mock-authorize` page):
 * the account becomes ACTIVE, or FAILED with `fail`, and the returned URL
 * is the callback to redirect to, as Composio would. The link works once.
 * `userId` must be the user the link was minted for.
 */
export function completeMockLink(
  token: string,
  { userId, fail = false }: { userId: string; fail?: boolean },
): string {
  if (!connectionsMocked()) {
    throw new Error("Mock links exist only with COMPOSIO_MOCK=true.");
  }
  const link = state().links.get(token);
  if (!link || link.userId !== userId || link.expiresAt < Date.now()) {
    throw new Error("This connect link is invalid or has expired.");
  }
  state().links.delete(token);
  const account = state().accounts.get(link.accountId);
  if (account) {
    account.status = fail ? "FAILED" : "ACTIVE";
  }
  const url = new URL(link.callbackUrl);
  url.searchParams.append("status", fail ? "failed" : "success");
  url.searchParams.append("connected_account_id", link.accountId);
  return url.href;
}

/** The toolkit a pending mock link connects, or null (for the page). */
export function mockLinkToolkit(token: string, userId: string): string | null {
  const link = state().links.get(token);
  return link && link.userId === userId && link.expiresAt >= Date.now()
    ? link.toolkit
    : null;
}

/** Test controls. Never called by app code. */
export const mockConnections = {
  reset() {
    globalForMock.__connectionsMock = freshState();
  },
  /** Raw Composio toolkit items to serve, or null for the built-in list. */
  setCatalogue(items: unknown[] | null) {
    state().catalogue = items;
  },
  setCatalogueFailure(error: Error | null) {
    state().catalogueFailure = error;
  },
  /** An account as Composio would hold it, optionally filed under another user id. */
  addAccount(account: {
    userId: string;
    toolkit: string;
    status?: AccountStatus;
    listedUnder?: string;
  }): string {
    const id = nextId("ca");
    state().accounts.set(id, {
      id,
      userId: account.userId,
      listedUnder: account.listedUnder ?? account.userId,
      toolkit: account.toolkit,
      status: account.status ?? "ACTIVE",
      createdAt: new Date().toISOString(),
    });
    return id;
  },
  setUsageFailure(
    error: Error | null,
    { laterPagesOnly = false }: { laterPagesOnly?: boolean } = {},
  ) {
    state().usageFailure = error;
    state().failLaterPages = laterPagesOnly;
  },
  usageReads(): number {
    return state().usageReads;
  },
  /** An app call as code left running in the sandbox would make it. */
  addAppCall(sessionId: string, toolkit: string) {
    logAppCall(sessionId, toolkit);
  },
  hasAccount(id: string): boolean {
    return state().accounts.has(id);
  },
  sessionCount(): number {
    return state().sessions.size;
  },
  toolLookups(): number {
    return state().toolLookups;
  },
  /** The tool slugs multi-execute was asked to run, in order. */
  executedTools(): string[] {
    return [...state().executed];
  },
};
