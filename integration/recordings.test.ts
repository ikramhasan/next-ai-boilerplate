import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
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
import { appSetting } from "@/db/schema/admin";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { modelCall } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { transcription } from "@/db/schema/transcription";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
import {
  MAX_ACTIVE_TRANSCRIPTIONS,
  MAX_RECORDING_BYTES,
  RECORDING_PART_BYTES,
} from "@/lib/attachments/limits";
import {
  loadAttachmentForModel,
  verifyAttachmentsOwned,
} from "@/lib/attachments/model";
import { deleteAllUserAttachments } from "@/lib/attachments/store";
import { getCreditBalance, readCreditBalance } from "@/lib/credits/balance";
import { getCreditUsage } from "@/lib/credits/usage";
import { objectSize } from "@/lib/storage/s3";
import { transcriptionCharge } from "@/lib/transcription/charge";
import type { RecordingState } from "@/lib/transcription/protocol";
import type { TranscriptToken } from "@/lib/transcription/transcript";
import {
  ProviderError,
  type ProviderJob,
  type TranscriptionProvider,
} from "@/lib/transcription/types";
import {
  BASE,
  type Browser,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

/*
 * Recordings through their real routes, database and storage, with a
 * stand-in for the provider that keeps files and jobs like the real one:
 * what a user pays, what is left behind, and what happens when a step
 * fails, the process dies or the user changes their mind.
 */

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const envOverrides = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/env")>();
  return {
    env: new Proxy(actual.env, {
      get: (target, key: string) =>
        key in envOverrides
          ? envOverrides[key]
          : (target as Record<string, unknown>)[key],
    }),
  };
});

/** Everything the provider holds, and how it behaves. */
const remote = {
  files: new Map<string, { reference: string; bytes: number }>(),
  jobs: new Map<string, { reference: string }>(),
  started: 0,
  result: {
    status: "completed",
    durationMs: 90_500,
    unreadable: false,
  } as ProviderJob,
  tokens: [
    { text: "Hello there.", startMs: 0, speaker: "1" },
  ] as TranscriptToken[],
  /** Runs at the start of a call by that name; may throw or do things. */
  on: {} as Partial<Record<keyof TranscriptionProvider, () => unknown>>,
};

const provider: TranscriptionProvider = {
  async upload({ body, size, reference }) {
    await remote.on.upload?.();
    let bytes = 0;
    for await (const chunk of body) {
      bytes += chunk.byteLength;
    }
    expect(bytes).toBe(size);
    const id = crypto.randomUUID();
    remote.files.set(id, { reference, bytes });
    return id;
  },
  async start(fileId, reference) {
    expect(remote.files.has(fileId)).toBe(true);
    const id = crypto.randomUUID();
    remote.jobs.set(id, { reference });
    remote.started++;
    // After: the job exists even when its answer is lost.
    await remote.on.start?.();
    return id;
  },
  async job(id) {
    await remote.on.job?.();
    return remote.jobs.has(id) ? remote.result : null;
  },
  async transcript() {
    await remote.on.transcript?.();
    return remote.tokens;
  },
  async deleteJob(id) {
    if ((await remote.on.deleteJob?.()) === false) {
      return false;
    }
    remote.jobs.delete(id);
    return true;
  },
  async deleteFile(id) {
    remote.files.delete(id);
  },
  async find(reference) {
    const idsOf = (list: Map<string, { reference: string }>) =>
      [...list]
        .filter(([, entry]) => entry.reference === reference)
        .map(([id]) => id);
    return { fileIds: idsOf(remote.files), jobIds: idsOf(remote.jobs) };
  },
};
vi.mock("@/lib/transcription/provider", () => ({
  transcriptionProvider: () => provider,
}));

// The routes start the work in the background; here a test runs it.
const kicked: string[] = [];
vi.mock("@/lib/transcription/worker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/transcription/worker")>()),
  kickTranscription: (id: string) => {
    kicked.push(id);
  },
}));
const { runTranscription, resumeTranscriptions } = await import(
  "@/lib/transcription/worker"
);

const FAST = { sendRetryMs: [1, 1], pollMs: () => 5 };
const run = (id: string) => runTranscription(id, FAST);

type TestUser = Awaited<ReturnType<typeof createVerifiedUser>>;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  await clearRateLimits();
  alice = await createVerifiedUser("rec-a");
  bob = await createVerifiedUser("rec-b");
  await getCreditBalance(alice.id);
  await getCreditBalance(bob.id);
});

beforeEach(async () => {
  await clearRateLimits();
  kicked.length = 0;
  remote.files.clear();
  remote.jobs.clear();
  remote.started = 0;
  remote.on = {};
  remote.result = {
    status: "completed",
    durationMs: 90_500,
    unreadable: false,
  };
  remote.tokens = [{ text: "Hello there.", startMs: 0, speaker: "1" }];
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
});

afterAll(async () => {
  for (const { id } of [alice, bob]) {
    await deleteAllUserAttachments(id).catch(() => undefined);
    await db.delete(modelCall).where(eq(modelCall.userId, id));
    await db.delete(transcription).where(eq(transcription.userId, id));
  }
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(path.join(process.cwd(), "test-fixtures/recordings", name)),
  );

// --- Requests ----------------------------------------------------------------

async function request(
  as: Browser,
  method: string,
  url: string,
  body?: Uint8Array | string,
) {
  const headers = as.headers(
    body instanceof Uint8Array
      ? { "content-length": String(body.byteLength) }
      : {},
  );
  setRequestHeaders(headers);
  return new Request(`${BASE}${url}`, { method, headers, body } as RequestInit);
}

async function open(as: Browser, filename: string, size: number) {
  const { POST } = await import("@/app/api/attachments/recordings/route");
  const url = "/api/attachments/recordings";
  return POST(
    await request(as, "POST", url, JSON.stringify({ filename, size })),
    {},
  );
}

async function part(as: Browser, id: string, number: number, body: Uint8Array) {
  const { PUT } = await import(
    "@/app/api/attachments/recordings/[id]/parts/[part]/route"
  );
  return PUT(
    await request(
      as,
      "PUT",
      `/api/attachments/recordings/${id}/parts/${number}`,
      body,
    ),
    { params: Promise.resolve({ id, part: String(number) }) },
  );
}

const itemRoute = () => import("@/app/api/attachments/recordings/[id]/route");

async function start(as: Browser, id: string) {
  const { POST } = await itemRoute();
  return POST(await request(as, "POST", `/api/attachments/recordings/${id}`), {
    params: Promise.resolve({ id }),
  });
}

async function stateOf(as: Browser, id: string) {
  const { GET } = await itemRoute();
  const response = await GET(
    await request(as, "GET", `/api/attachments/recordings/${id}`),
    { params: Promise.resolve({ id }) },
  );
  return response.status === 200
    ? ((await response.json()) as RecordingState)
    : response.status;
}

async function remove(as: Browser, id: string) {
  const { DELETE } = await import("@/app/api/attachments/[id]/route");
  return DELETE(await request(as, "DELETE", `/api/attachments/${id}`), {
    params: Promise.resolve({ id }),
  });
}

/** Upload a whole file; the attachment's id. */
async function uploaded(as: Browser, name: string, file = fixture(name)) {
  const opened = await open(as, name, file.byteLength);
  expect(opened.status).toBe(201);
  const { id } = (await opened.json()) as { id: string };
  for (let at = 0, n = 1; at < file.byteLength; at += RECORDING_PART_BYTES) {
    const sent = await part(
      as,
      id,
      n++,
      file.slice(at, at + RECORDING_PART_BYTES),
    );
    expect(sent.status).toBe(204);
  }
  return id;
}

/** Upload and start; the attachment's and the transcription's id. */
async function begun(as: Browser, name = "voice.wav") {
  const id = await uploaded(as, name);
  const response = await start(as, id);
  expect(await response.json()).toEqual({ state: "transcribing" });
  const job = kicked.at(-1);
  if (!job) {
    throw new Error("no work was started");
  }
  return { id, job };
}

const rowOf = async (id: string) =>
  (await db.select().from(transcription).where(eq(transcription.id, id)))[0];
const callOf = async (id: string) =>
  (
    await db
      .select()
      .from(modelCall)
      .where(eq(modelCall.callKey, `transcription:${id}`))
  )[0];
const attachmentOf = async (id: string) =>
  (await db.select().from(attachment).where(eq(attachment.id, id)))[0];
const credits = async (userId: string) =>
  (await readCreditBalance(userId)).remainingMicros;
const nothingLeft = () => {
  expect(remote.files.size).toBe(0);
  expect(remote.jobs.size).toBe(0);
};

const PRICE = (seconds: number) =>
  transcriptionCharge(seconds, 7500, "reported").creditMicros;

/** Give the user exactly `micros` credits (grants are append-only). */
async function setCredits(userId: string, micros: number) {
  await db.insert(creditGrant).values({
    userId,
    kind: "admin",
    amountMicros: micros - (await credits(userId)),
    note: "test",
  });
}

describe("attaching a recording", () => {
  it("is transcribed once, and the model reads the transcript", async () => {
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser, "voice.wav");
    // Not sendable, nor served, before the transcript is there.
    expect(
      await verifyAttachmentsOwned({ attachmentIds: [id], userId: alice.id }),
    ).toBe(false);
    // Reserved from the length the file states: one second.
    expect(before - (await credits(alice.id))).toBe(PRICE(1));

    await run(job);
    const state = await stateOf(alice.browser, id);
    expect(state).toMatchObject({
      state: "ready",
      attachment: {
        id,
        url: `/api/attachments/${id}`,
        mediaType: "audio/wav",
        filename: "voice.wav",
        silent: false,
        truncated: false,
      },
    });
    const read = await loadAttachmentForModel({
      attachmentId: id,
      userId: alice.id,
    });
    expect(read?.mediaType).toBe("text/plain");
    expect(new TextDecoder().decode(read?.data)).toBe(
      "[Automatic transcript of an audio recording, 1:30 long. It may contain mistakes.]\n\n[0:00] Hello there.\n",
    );
    // Settled to the provider's length, rounded up to a second.
    expect(before - (await credits(alice.id))).toBe(PRICE(91));
    expect(await callOf(job)).toMatchObject({
      status: "completed",
      purpose: "transcription",
      servedModelId: "soniox/stt-async-v6",
      price: { billedSeconds: 91, basis: "reported" },
    });
    nothingLeft();
    expect(await rowOf(job)).toMatchObject({
      status: "completed",
      cleanupDue: false,
      providerFileId: null,
      providerJobId: null,
      leaseToken: null,
    });

    // Asked for again, it is not transcribed again.
    expect(await (await start(alice.browser, id)).json()).toMatchObject({
      state: "ready",
    });
    await run(job);
    expect(remote.started).toBe(1);
    expect(before - (await credits(alice.id))).toBe(PRICE(91));
  });

  it("downloads as the file it was, never as a page", async () => {
    const { id, job } = await begun(alice.browser, "clip.mov");
    await run(job);
    const { GET } = await import("@/app/api/attachments/[id]/route");
    const response = await GET(
      await request(alice.browser, "GET", `/api/attachments/${id}`),
      { params: Promise.resolve({ id }) },
    );
    expect(response.headers.get("content-type")).toBe("video/quicktime");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      fixture("clip.mov"),
    );
  });

  it("goes up in parts, in any order and more than once", async () => {
    const wav = fixture("voice.wav");
    const file = new Uint8Array(RECORDING_PART_BYTES + 1000);
    file.set(wav);
    const opened = await open(alice.browser, "long.wav", file.byteLength);
    const { id } = (await opened.json()) as { id: string };
    const first = file.slice(0, RECORDING_PART_BYTES);
    const second = file.slice(RECORDING_PART_BYTES);
    expect((await part(alice.browser, id, 2, second)).status).toBe(204);
    // Not whole yet.
    expect((await start(alice.browser, id)).status).toBe(409);
    expect((await part(alice.browser, id, 1, first)).status).toBe(204);
    expect((await part(alice.browser, id, 1, first)).status).toBe(204);
    // Parts of another size, and parts it does not have.
    expect((await part(alice.browser, id, 2, first)).status).toBe(400);
    expect((await part(alice.browser, id, 3, second)).status).toBe(404);
    expect((await part(alice.browser, id, 0, first)).status).toBe(404);
    // Two at once complete it once.
    const answers = await Promise.all([
      start(alice.browser, id),
      start(alice.browser, id),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(kicked).toHaveLength(1);
    await run(kicked[0] ?? "");
    expect(await stateOf(alice.browser, id)).toMatchObject({ state: "ready" });
  });

  it("refuses a file that is not what its name says, at the first part", async () => {
    const text = new TextEncoder().encode("not a song at all, only words");
    const opened = await open(alice.browser, "song.mp3", text.byteLength);
    const { id } = (await opened.json()) as { id: string };
    const refused = await part(alice.browser, id, 1, text);
    expect(refused.status).toBe(415);
    expect(await refused.json()).toEqual({ error: "unsupported_type" });
    expect(await attachmentOf(id)).toBeUndefined();
  });

  it("names the file after what it is", async () => {
    const id = await uploaded(alice.browser, "x.mp3", fixture("voice.wav"));
    await start(alice.browser, id);
    expect((await attachmentOf(id))?.filename).toBe("x.wav");
    await run(kicked[0] ?? "");
  });

  it("refuses sizes and lengths over the limits", async () => {
    const big = await open(alice.browser, "a.mp4", MAX_RECORDING_BYTES + 1);
    expect(big.status).toBe(413);
    expect((await open(alice.browser, "a.mp4", 0)).status).toBe(400);
    // A WAV that says it plays 1 byte a second: 8,000 seconds, then more.
    const file = fixture("voice.wav");
    const rate = Buffer.from(file).indexOf("fmt ") + 16;
    new DataView(file.buffer).setUint32(rate, 1, true);
    const long = new Uint8Array(12_000);
    long.set(file);
    new DataView(long.buffer).setUint32(
      Buffer.from(long).indexOf("data") + 4,
      0,
      true,
    );
    const id = await uploaded(alice.browser, "long.wav", long);
    const refused = await start(alice.browser, id);
    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({ error: "recording_too_long" });
    expect(await attachmentOf(id)).toBeUndefined();
    expect(kicked).toHaveLength(0);
  });

  it("is nobody else's", async () => {
    const { id, job } = await begun(alice.browser);
    expect(await stateOf(bob.browser, id)).toBe(404);
    expect((await start(bob.browser, id)).status).toBe(404);
    expect((await part(bob.browser, id, 1, new Uint8Array(1000))).status).toBe(
      404,
    );
    expect((await remove(bob.browser, id)).status).toBe(404);
    expect(await stateOf(alice.browser, "nonsense")).toBe(404);
    await run(job);
  });

  it("is not offered without a key or the mock", async () => {
    envOverrides.AI_MOCK = false;
    envOverrides.SONIOX_API_KEY = undefined;
    const refused = await open(alice.browser, "a.mp3", 100);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({
      error: "transcription_unavailable",
    });
  });

  it("says when nothing was said", async () => {
    remote.tokens = [];
    const { id, job } = await begun(alice.browser);
    await run(job);
    expect(await stateOf(alice.browser, id)).toMatchObject({
      state: "ready",
      attachment: { silent: true },
    });
  });
});

describe("what it costs", () => {
  it("is refused without credits before anything is stored or sent", async () => {
    await setCredits(bob.id, 0);
    const refused = await open(bob.browser, "a.mp3", 1000);
    expect(refused.status).toBe(402);
    expect(await refused.json()).toEqual({ error: "out_of_credits" });
    expect(
      await db.select().from(attachment).where(eq(attachment.userId, bob.id)),
    ).toHaveLength(0);
  });

  it("is refused when the file says it costs more than is left", async () => {
    await setCredits(bob.id, PRICE(3) - 1);
    const id = await uploaded(bob.browser, "memo.m4a");
    const refused = await start(bob.browser, id);
    expect(refused.status).toBe(402);
    expect(await refused.json()).toEqual({ error: "not_enough_credits" });
    expect(kicked).toHaveLength(0);
    expect(await credits(bob.id)).toBe(PRICE(3) - 1);
    // Kept: with credits it starts without uploading again.
    expect(await stateOf(bob.browser, id)).toEqual({
      state: "failed",
      error: "not_started",
    });
    await setCredits(bob.id, PRICE(10));
    expect((await start(bob.browser, id)).status).toBe(200);
    await run(kicked[0] ?? "");
  });

  it("lets files started side by side spend the same credits once", async () => {
    await setCredits(bob.id, PRICE(1) + 1);
    const ids = [
      await uploaded(bob.browser, "voice.wav"),
      await uploaded(bob.browser, "voice.aiff"),
      await uploaded(bob.browser, "voice.wav"),
    ];
    const answers = await Promise.all(ids.map((id) => start(bob.browser, id)));
    const statuses = answers.map(({ status }) => status);
    expect(statuses.sort()).toEqual([200, 402, 402]);
    expect(await credits(bob.id)).toBeGreaterThanOrEqual(0);
    for (const id of kicked) {
      await run(id);
    }
  });

  it("reserves the provider's longest for a file that does not say", async () => {
    await setCredits(bob.id, PRICE(3600));
    const { job } = await begun(bob.browser, "fragmented.mp4");
    expect(await credits(bob.id)).toBe(PRICE(3600) - PRICE(18_000));
    // Meanwhile nothing else starts on credits that may be gone.
    expect((await open(bob.browser, "a.mp3", 1000)).status).toBe(402);
    await run(job);
    expect(await credits(bob.id)).toBe(PRICE(3600) - PRICE(91));
  });

  it("is still charged when the user removes the file meanwhile", async () => {
    await setCredits(alice.id, PRICE(100_000));
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser);
    const row = await attachmentOf(id);
    remote.on.job = async () => {
      remote.on.job = undefined;
      expect((await remove(alice.browser, id)).status).toBe(204);
    };
    await run(job);
    expect(before - (await credits(alice.id))).toBe(PRICE(91));
    nothingLeft();
    // Neither the recording nor a transcript stays with us.
    expect(await objectSize(row?.originalKey as never)).toBeNull();
    expect(await objectSize(row?.storageKey as never)).toBeNull();
    // The row goes once nothing needs it.
    await resumeTranscriptions();
    expect(await rowOf(job)).toBeUndefined();
    expect(await callOf(job)).toMatchObject({ status: "completed" });
  });

  it("costs nothing when removed before the provider began", async () => {
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser);
    await remove(alice.browser, id);
    await run(job);
    expect(remote.started).toBe(0);
    expect(await credits(alice.id)).toBe(before);
    nothingLeft();

    // Removed while the file was on its way there: not started either.
    const second = await begun(alice.browser);
    const original = provider.upload;
    provider.upload = async (input) => {
      const fileId = await original(input);
      await remove(alice.browser, second.id);
      return fileId;
    };
    try {
      await run(second.job);
    } finally {
      provider.upload = original;
    }
    expect(remote.started).toBe(0);
    expect(await credits(alice.id)).toBe(before);
    nothingLeft();
  });

  it("costs nothing when it fails, and can be tried again", async () => {
    const before = await credits(alice.id);
    remote.result = { status: "failed", durationMs: null, unreadable: false };
    const { id, job } = await begun(alice.browser);
    await run(job);
    expect(await stateOf(alice.browser, id)).toEqual({
      state: "failed",
      error: "unavailable",
    });
    expect(await credits(alice.id)).toBe(before);
    expect(await callOf(job)).toBeUndefined();
    nothingLeft();

    remote.result = {
      status: "completed",
      durationMs: 1000,
      unreadable: false,
    };
    expect(await (await start(alice.browser, id)).json()).toEqual({
      state: "transcribing",
    });
    await run(kicked[1] ?? "");
    expect(await stateOf(alice.browser, id)).toMatchObject({ state: "ready" });
    expect(before - (await credits(alice.id))).toBe(PRICE(1));
  });

  it("shows on the user's usage page as recordings", async () => {
    const usage = await getCreditUsage(alice.id, "UTC");
    const [source] = usage.sources.filter(
      ({ kind }) => kind === "transcription",
    );
    expect(source?.creditMicros).toBeGreaterThan(0);
    expect(usage.sources.some(({ kind }) => kind === "deleted")).toBe(false);
  });

  it("outlives the account", async () => {
    const carol = await createVerifiedUser("rec-c");
    await getCreditBalance(carol.id);
    const { job } = await begun(carol.browser);
    remote.on.job = async () => {
      remote.on.job = undefined;
      await deleteAllUserAttachments(carol.id);
      await db.delete(user).where(eq(user.id, carol.id));
    };
    await run(job);
    nothingLeft();
    const call = await callOf(job);
    expect(call).toMatchObject({
      status: "completed",
      userId: null,
      creditMicros: PRICE(91),
    });
    await db.delete(modelCall).where(eq(modelCall.id, call?.id ?? ""));
  });
});

describe("when things go wrong", () => {
  it("sends again after a passing failure, and finds what was started", async () => {
    const { id, job } = await begun(alice.browser);
    let calls = 0;
    // The job is created, but its answer is lost.
    remote.on.start = () => {
      calls++;
      if (calls === 1) {
        throw new ProviderError("lost", "retry");
      }
    };
    await run(job);
    expect(await stateOf(alice.browser, id)).toMatchObject({ state: "ready" });
    // Adopted, not paid twice.
    expect(remote.started).toBe(1);
    nothingLeft();
  });

  it("gives up when the provider stays away, leaving nothing there", async () => {
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser);
    remote.on.upload = () => {
      throw new ProviderError("down", "retry");
    };
    await run(job);
    expect(await stateOf(alice.browser, id)).toEqual({
      state: "failed",
      error: "unavailable",
    });
    expect((await rowOf(job))?.attempts).toBe(3);
    expect(await credits(alice.id)).toBe(before);
    nothingLeft();
  });

  it("says when it is the file", async () => {
    const { id, job } = await begun(alice.browser);
    remote.on.upload = () => {
      throw new ProviderError("no audio", "unreadable");
    };
    await run(job);
    expect(await stateOf(alice.browser, id)).toEqual({
      state: "failed",
      error: "unreadable",
    });
  });

  it("is carried on after the process died, wherever it was", async () => {
    // Died after the job was created, before it was noted down.
    const { id, job } = await begun(alice.browser);
    remote.files.set("left-file", { reference: job, bytes: 1 });
    remote.jobs.set("left-job", { reference: job });
    await db
      .update(transcription)
      .set({
        status: "sending",
        attempts: 1,
        cleanupDue: true,
        leaseToken: crypto.randomUUID(),
        leaseUntil: sql`now() + interval '1 minute'`,
      })
      .where(eq(transcription.id, job));
    // Held by the other process until its lease runs out.
    await run(job);
    expect((await rowOf(job))?.status).toBe("sending");
    await db
      .update(transcription)
      .set({ leaseUntil: sql`now() - interval '1 second'` })
      .where(eq(transcription.id, job));
    await run(job);
    expect(await stateOf(alice.browser, id)).toMatchObject({ state: "ready" });
    expect(remote.started).toBe(0);
    nothingLeft();
  });

  it("is worked on by one process at a time", async () => {
    const { job } = await begun(alice.browser);
    await Promise.all([run(job), run(job), run(job)]);
    expect(remote.started).toBe(1);
    nothingLeft();
  });

  it("stores and charges once when storing failed the first time", async () => {
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser);
    remote.on.transcript = () => {
      remote.on.transcript = undefined;
      throw new Error("the database went away");
    };
    await run(job);
    const row = await rowOf(job);
    expect(row?.status).toBe("transcribing");
    // Left alone for a moment, then the scheduler takes it.
    expect(row?.leaseUntil?.getTime()).toBeGreaterThan(Date.now());
    await db
      .update(transcription)
      .set({ leaseUntil: null })
      .where(eq(transcription.id, job));
    await run(job);
    expect(await stateOf(alice.browser, id)).toMatchObject({ state: "ready" });
    expect(before - (await credits(alice.id))).toBe(PRICE(91));
    nothingLeft();
  });

  it("comes back to delete what the provider still worked on", async () => {
    const { job } = await begun(alice.browser);
    remote.on.deleteJob = () => false;
    await run(job);
    expect(remote.files.size).toBe(1);
    expect(await rowOf(job)).toMatchObject({
      status: "completed",
      cleanupDue: true,
    });
    remote.on.deleteJob = undefined;
    await db
      .update(transcription)
      .set({ leaseUntil: null })
      .where(eq(transcription.id, job));
    await run(job);
    nothingLeft();
  });

  it("ends one the provider refuses to talk about", async () => {
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser);
    remote.on.job = () => {
      throw new ProviderError("the key was revoked", "refused");
    };
    await run(job);
    expect(await stateOf(alice.browser, id)).toEqual({ state: "transcribing" });
    await db
      .update(transcription)
      .set({ createdAt: sql`now() - interval '3 hours'`, leaseUntil: null })
      .where(eq(transcription.id, job));
    await run(job);
    expect(await stateOf(alice.browser, id)).toEqual({
      state: "failed",
      error: "timeout",
    });
    expect(await credits(alice.id)).toBe(before);
  });

  it("runs a few of a user's recordings at once, the rest wait", async () => {
    const ids: string[] = [];
    for (let n = 0; n <= MAX_ACTIVE_TRANSCRIPTIONS; n++) {
      ids.push(await uploaded(alice.browser, "voice.wav"));
    }
    const answers = await Promise.all(
      ids.map((id) => start(alice.browser, id)),
    );
    const refused = answers.filter(({ status }) => status === 429);
    expect(refused).toHaveLength(1);
    expect(await refused[0]?.json()).toEqual({
      error: "too_many_transcriptions",
    });
    for (const job of kicked) {
      await run(job);
    }
    const waiting = ids[answers.findIndex(({ status }) => status === 429)];
    expect((await start(alice.browser, waiting ?? "")).status).toBe(200);
    await run(kicked.at(-1) ?? "");
  });

  it("ends one that takes far too long", async () => {
    const before = await credits(alice.id);
    const { id, job } = await begun(alice.browser);
    remote.result = { status: "running", durationMs: null, unreadable: false };
    await db
      .update(transcription)
      .set({ createdAt: sql`now() - interval '3 hours'` })
      .where(eq(transcription.id, job));
    await run(job);
    expect(await stateOf(alice.browser, id)).toEqual({
      state: "failed",
      error: "timeout",
    });
    expect(await credits(alice.id)).toBe(before);
  });
});

describe("leaving nothing with us", () => {
  it("frees the quota of an upload that stopped, not of one going on", async () => {
    const half = MAX_RECORDING_BYTES;
    const idsOf = async (response: Response) =>
      ((await response.json()) as { id: string }).id;
    const stopped = await idsOf(await open(alice.browser, "a.mp4", half));
    const going = await idsOf(await open(alice.browser, "b.mp4", half));
    expect((await open(alice.browser, "c.mp4", half)).status).toBe(413);
    await db
      .update(attachment)
      .set({ updatedAt: sql`now() - interval '20 minutes'` })
      .where(eq(attachment.id, stopped));
    expect((await open(alice.browser, "c.mp4", half)).status).toBe(201);
    expect(await attachmentOf(stopped)).toBeUndefined();
    expect(await attachmentOf(going)).toBeDefined();
    await deleteAllUserAttachments(alice.id);
    await db.delete(attachment).where(eq(attachment.userId, alice.id));
  });

  it("drops the parts of an upload that was cancelled or left", async () => {
    const opened = await open(alice.browser, "a.wav", RECORDING_PART_BYTES + 9);
    const { id } = (await opened.json()) as { id: string };
    const body = new Uint8Array(RECORDING_PART_BYTES);
    body.set(fixture("voice.wav"));
    expect((await part(alice.browser, id, 1, body)).status).toBe(204);
    await db
      .update(attachment)
      .set({ createdAt: sql`now() - interval '2 days'` })
      .where(and(eq(attachment.id, id), eq(attachment.userId, alice.id)));
    await cleanupUnattachedAttachments();
    expect(await attachmentOf(id)).toBeUndefined();
    // The upload is gone from storage too: a late part finds nothing.
    expect((await part(alice.browser, id, 1, body)).status).toBe(404);
  });
});

describe("while chat is paused", () => {
  it("starts nothing new", async () => {
    const [settings] = await db.select().from(appSetting);
    await db
      .insert(appSetting)
      .values({ chatEnabled: false })
      .onConflictDoUpdate({
        target: appSetting.id,
        set: { chatEnabled: false },
      });
    try {
      const refused = await open(alice.browser, "a.mp3", 100);
      expect(refused.status).toBe(503);
      expect(await refused.json()).toEqual({ error: "transcription_paused" });
    } finally {
      await db
        .update(appSetting)
        .set({ chatEnabled: settings?.chatEnabled ?? true });
    }
  });
});
