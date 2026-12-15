import { networkInterfaces } from "node:os";
import { expect, test } from "@playwright/test";
import type { Client } from "pg";
import { MAX_CONCURRENT_RUNS_PER_USER } from "../src/lib/ai/limits.ts";
import {
  ChatClient,
  database,
  signIn,
  userMessage,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * Attacks on the running production server: the workflow routes from
 * outside, races on the start of a turn, and the message-id oracle.
 */

test.setTimeout(180_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

/** This machine's addresses other than loopback (LAN, Docker bridges). */
function externalAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry && !entry.internal && entry.family === "IPv4")
    .map((entry) => entry?.address ?? "");
}

const WORKFLOW_PATHS = [
  "/.well-known/workflow/v1/flow",
  "/.well-known/workflow/v1/flow?__health",
  "/.well-known/workflow/v1/webhook/some-token",
  "/%2ewell-known/workflow/v1/flow",
  "/.well-known/workflow/v1/../v1/flow",
];

const CLOUDFLARE = {
  "cf-connecting-ip": "198.51.100.4",
  "cf-ray": "8f0000000000aaaa-AMS",
};

test("the workflow routes refuse every request but the worker's own", async ({
  baseURL,
}) => {
  const port = new URL(baseURL ?? "").port;
  const addresses = externalAddresses();
  // A machine without a non-loopback address cannot run the outside half.
  expect(addresses.length).toBeGreaterThan(0);
  const origins = [
    ...addresses.map((address) => `http://${address}:${port}`),
    // Loopback without the worker's credential, or with a guessed one.
    `http://127.0.0.1:${port}`,
  ];
  const variants: Record<string, string>[] = [
    {},
    CLOUDFLARE,
    // A guessed credential, alone and with Cloudflare's headers.
    { authorization: `Basic ${btoa("workflow:guess")}` },
    { ...CLOUDFLARE, authorization: `Basic ${btoa("workflow:guess")}` },
  ];
  const attempts = origins.flatMap((origin) =>
    WORKFLOW_PATHS.flatMap((path) =>
      variants.flatMap((extra) =>
        ["POST", "GET"].map((method) => ({
          url: `${origin}${path}`,
          method,
          extra,
        })),
      ),
    ),
  );
  for (const { url, method, extra } of attempts) {
    const response = await fetch(url, {
      method,
      headers: { "content-type": "application/json", ...extra },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
    const where = `${method} ${url} ${JSON.stringify(extra)}`;
    expect(response.status, where).toBe(404);
    // The refusal route's answer: the workflow route never ran.
    expect(await response.json(), where).toEqual({ error: "not_found" });
  }
  // The server itself still answers from outside.
  const outside = `http://${addresses[0]}:${port}`;
  expect((await fetch(`${outside}/api/health`)).status).toBe(200);
});

test("the peer address cannot be forged with a header", async ({ baseURL }) => {
  // The guard replaces a client-sent x-app-peer-ip: sending a public
  // address does not give a loopback request a per-IP rate-limit bucket.
  await db.query("delete from rate_limit where key not like 'app:%'");
  const email = `e2e-peer-${crypto.randomUUID().slice(0, 8)}@example.com`;
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(`${baseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseURL ?? "",
        "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX",
        "x-app-peer-ip": "198.51.100.77",
        "x-app-client-ip": "198.51.100.78",
        "x-forwarded-for": "198.51.100.79",
      },
      body: JSON.stringify({ email, password: "wrong password 123" }),
    });
    expect(response.status).toBe(401);
  }
  const { rows } = await db.query(
    "select key from rate_limit where key like '%198.51.100.%'",
  );
  expect(rows).toEqual([]);
});

async function client(baseURL: string | undefined, label: string) {
  return new ChatClient(await signIn(db, baseURL ?? "", label));
}

async function runningRuns(userId: string): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    "select count(*)::int as count from run where user_id = $1 and status = 'running'",
    [userId],
  );
  return rows[0]?.count ?? 0;
}

test("parallel turns of one user never exceed the concurrency cap", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "race");
  const chatIds = Array.from({ length: 12 }, () => crypto.randomUUID());
  const results = await Promise.all(
    chatIds.map((chatId) =>
      chat.send(chatId, "Race mock:slow", { cutAfter: 1 }),
    ),
  );
  const started = chatIds.filter((_, index) => results[index]?.status === 200);
  const refused = results.filter((result) => result.status !== 200);
  expect(started).toHaveLength(MAX_CONCURRENT_RUNS_PER_USER);
  for (const result of refused) {
    expect(result.status).toBe(429);
    expect(result.body).toMatchObject({
      error: { code: "concurrency-limit" },
    });
  }
  expect(await runningRuns(chat.session.userId)).toBe(
    MAX_CONCURRENT_RUNS_PER_USER,
  );
  // Refused turns left nothing behind.
  const { rows } = await db.query<{ count: number }>(
    "select count(*)::int as count from chat where user_id = $1",
    [chat.session.userId],
  );
  expect(rows[0]?.count).toBe(MAX_CONCURRENT_RUNS_PER_USER);
  for (const chatId of started) {
    await chat.stop(chatId);
  }
  for (const chatId of started) {
    await waitForIdle(db, chatId);
  }
});

test("parallel turns in one chat start exactly one run", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "race-one");
  const chatId = crypto.randomUUID();
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      chat.send(chatId, "Same chat mock:slow", { cutAfter: 1 }),
    ),
  );
  const statuses = results.map((result) => result.status);
  expect(statuses.filter((status) => status === 200)).toHaveLength(1);
  for (const status of statuses.filter((value) => value !== 200)) {
    // The chat is busy (409), or the user's other starts are waiting their
    // turn behind this one (429): never a second run.
    expect([409, 429]).toContain(status);
  }
  const { rows } = await db.query<{ count: number }>(
    "select count(*)::int as count from run where chat_id = $1",
    [chatId],
  );
  expect(rows[0]?.count).toBe(1);
  await chat.stop(chatId);
  await waitForIdle(db, chatId);
});

test("a message id answers the same whether unused or someone else's", async ({
  baseURL,
}) => {
  const alice = await client(baseURL, "oracle-alice");
  const bob = await client(baseURL, "oracle-bob");
  const aliceChat = crypto.randomUUID();
  const aliceMessage = userMessage("Alice's secret");
  const first = await alice.post({
    id: aliceChat,
    trigger: "submit-message",
    message: aliceMessage,
  });
  expect(first.status).toBe(200);
  await waitForIdle(db, aliceChat);

  // Bob sends one message with a fresh id and one with Alice's id.
  const outcomes: { status: number; finished: boolean }[] = [];
  for (const id of [crypto.randomUUID(), aliceMessage.id]) {
    const chatId = crypto.randomUUID();
    const result = await bob.post({
      id: chatId,
      trigger: "submit-message",
      message: { ...userMessage("Is this id taken?"), id },
    });
    await waitForIdle(db, chatId);
    outcomes.push({ status: result.status, finished: result.finished });
  }
  expect(outcomes[1]).toEqual(outcomes[0]);
  expect(outcomes[0]).toEqual({ status: 200, finished: true });

  // Alice's message is untouched, and still in her chat only.
  const { rows } = await db.query(
    "select chat_id, parts from message where id = $1",
    [aliceMessage.id],
  );
  expect(rows).toEqual([{ chat_id: aliceChat, parts: aliceMessage.parts }]);

  // Sending the same message twice in one's own chat is still refused.
  const again = await alice.post({
    id: aliceChat,
    trigger: "submit-message",
    message: aliceMessage,
  });
  expect(again.status).toBe(409);
  expect(again.body).toMatchObject({ error: { code: "duplicate-message" } });
});

test("someone else's objects answer exactly like missing ones", async ({
  baseURL,
}) => {
  const alice = await client(baseURL, "acl-alice");
  const bob = await client(baseURL, "acl-bob");
  const png = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    ),
    (char) => char.charCodeAt(0),
  );
  const upload = await alice.upload(png, "dot.png");
  const chatId = crypto.randomUUID();
  const first = await alice.post(
    {
      id: chatId,
      trigger: "submit-message",
      message: userMessage("Private mock:slow", [
        {
          type: "file",
          mediaType: upload.mediaType,
          filename: upload.filename,
          url: upload.url,
        },
      ]),
    },
    { cutAfter: 2 },
  );
  expect(first.status).toBe(200);
  const runId = first.headers.get("x-workflow-run-id") ?? "";
  const messageId = first.headers.get("x-message-id") ?? "";

  async function ask(as: ChatClient, method: string, path: string) {
    const response = await fetch(`${baseURL}${path}`, {
      method,
      headers: { origin: baseURL ?? "", cookie: as.session.cookie },
    });
    return { status: response.status, body: await response.text() };
  }
  const missingChat = crypto.randomUUID();
  const missingId = crypto.randomUUID();
  const pairs: [string, string, string][] = [
    ["GET", `/api/chats/${chatId}`, `/api/chats/${missingChat}`],
    ["GET", `/api/chat/${chatId}/stream`, `/api/chat/${missingChat}/stream`],
    [
      "GET",
      `/api/chat/${chatId}/runs/${runId}/stream`,
      `/api/chat/${missingChat}/runs/wrun_missing/stream`,
    ],
    ["POST", `/api/chat/${chatId}/stop`, `/api/chat/${missingChat}/stop`],
    [
      "GET",
      `/api/chats/messages/${messageId}/trace`,
      `/api/chats/messages/${missingId}/trace`,
    ],
    ["GET", upload.url, `/api/attachments/${missingId}`],
    ["DELETE", upload.url, `/api/attachments/${missingId}`],
  ];
  for (const [method, theirs, missing] of pairs) {
    const asBob = await ask(bob, method, theirs);
    expect(asBob.status, `${method} ${theirs}`).toBe(404);
    expect(asBob, `${method} ${theirs}`).toEqual(
      await ask(bob, method, missing),
    );
  }
  // Alice still has all of it. Her file goes out under the policy that lets
  // an upload load and run nothing, not under the app's own
  // (`next.config.ts` repeats it for this path: a header set there wins).
  const own = await fetch(`${baseURL}${upload.url}`, {
    headers: { cookie: alice.session.cookie },
  });
  expect(own.status).toBe(200);
  expect(own.headers.get("content-security-policy")).toBe(
    "default-src 'none'; sandbox",
  );
  expect(own.headers.get("x-content-type-options")).toBe("nosniff");
  expect((await ask(alice, "GET", `/api/chats/${chatId}`)).status).toBe(200);
  expect((await alice.stop(chatId)).status).toBe(202);
  await waitForIdle(db, chatId);
});
