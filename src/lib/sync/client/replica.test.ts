import { describe, expect, it } from "vitest";
import type { PullResponse, SyncChat, SyncMutation } from "@/lib/sync/protocol";
import {
  addLocal,
  addPending,
  applyPull,
  applySeed,
  createReplica,
  type ReplicaState,
  removeLocal,
  setOverlay,
  settlePending,
} from "./replica";
import { applyMutation, normalizeTitle, viewOf } from "./replica-view";

/** mulberry32: a tiny seeded PRNG, so a failing seed can be replayed. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function uuid(n: number) {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

function chat(n: number, extra: Partial<SyncChat> = {}): SyncChat {
  const time = new Date(Date.UTC(2026, 11, 14, 10, n)).toISOString();
  return {
    id: uuid(n),
    title: `Chat ${n}`,
    modelId: "claude-opus-5-5",
    effort: "medium",
    pinned: false,
    archived: false,
    createdAt: time,
    lastMessageAt: time,
    running: false,
    unread: false,
    sharing: null,
    version: 1,
    contentVersion: 1,
    ...extra,
  };
}

function pull(
  chats: SyncChat[],
  cursor: number,
  extra: Partial<PullResponse> = {},
): PullResponse {
  return {
    userId: "u1",
    epoch: "1.a",
    persist: true,
    reset: false,
    cursor,
    chats,
    deleted: [],
    more: false,
    ...extra,
  };
}

/**
 * A model of the server's feed: every id carries the version of its last
 * change (a row or a tombstone). A pull lists the ids changed after
 * `since`, oldest version first, as they are now.
 */
class FakeServer {
  rows = new Map<string, SyncChat>();
  tombstones = new Map<string, number>();
  head = 0;
  epoch = "1.a";

  change(row: SyncChat) {
    this.head += 1;
    const contentVersion =
      this.rows.get(row.id)?.contentVersion ?? row.contentVersion;
    this.rows.set(row.id, { ...row, version: this.head, contentVersion });
  }

  remove(id: string) {
    if (!this.rows.delete(id)) {
      return;
    }
    this.head += 1;
    this.tombstones.set(id, this.head);
  }

  apply(mutation: SyncMutation): boolean {
    const row = this.rows.get(mutation.args.chatId);
    if (!row) {
      return false;
    }
    const next = applyMutation(row, mutation);
    if (next) {
      this.change(next);
    } else {
      this.remove(row.id);
    }
    return true;
  }

  pull(since: number, pageSize: number, reset = false): PullResponse {
    const from = reset ? 0 : since;
    const changes: { id: string; version: number; row?: SyncChat }[] = [];
    for (const row of this.rows.values()) {
      if (row.version > from) {
        changes.push({ id: row.id, version: row.version, row });
      }
    }
    if (!reset) {
      for (const [id, version] of this.tombstones) {
        if (version > from) {
          changes.push({ id, version });
        }
      }
    }
    changes.sort((a, b) => a.version - b.version);
    const page = changes.slice(0, pageSize);
    const more = changes.length > pageSize;
    return {
      userId: "u1",
      epoch: this.epoch,
      persist: true,
      reset,
      cursor: more ? (page.at(-1)?.version ?? from) : this.head,
      chats: page.flatMap((entry) => (entry.row ? [entry.row] : [])),
      deleted: page.flatMap((entry) => (entry.row ? [] : [entry.id])),
      more,
    };
  }

  newEpoch() {
    this.epoch = `1.e${this.head}`;
  }

  sorted() {
    return viewOf(createReplica({ chats: this.rows.values() }), 0);
  }
}

describe("applyPull", () => {
  it("upserts, deletes and moves the cursor", () => {
    let state = createReplica();
    ({ state } = applyPull(state, pull([chat(1), chat(2)], 2), 0));
    const result = applyPull(
      state,
      pull([chat(1, { title: "New", version: 3 })], 4, {
        deleted: [uuid(2)],
      }),
      0,
    );
    expect(result.summary.changedIds).toEqual([uuid(1)]);
    expect(result.summary.deletedIds).toEqual([uuid(2)]);
    expect(result.summary.contentChangedIds).toEqual([]);
    expect(result.state.cursor).toBe(4);
    expect(viewOf(result.state, 0).map((row) => row.title)).toEqual(["New"]);
  });

  it("reports content changes and ended runs", () => {
    let state = createReplica();
    ({ state } = applyPull(state, pull([chat(1, { running: true })], 1), 0));
    const { summary } = applyPull(
      state,
      pull([chat(1, { version: 2, contentVersion: 2 }), chat(2)], 2),
      0,
    );
    expect(summary.contentChangedIds).toEqual([uuid(1), uuid(2)]);
    expect(summary.runEndedIds).toEqual([uuid(1)]);
  });

  it("is a no-op when the same pull is applied twice", () => {
    let state = createReplica();
    ({ state } = applyPull(state, pull([chat(1)], 1), 0));
    const response = pull([chat(2, { version: 2 })], 2);
    ({ state } = applyPull(state, response, 0, 1));
    const again = applyPull(state, response, 0, 1);
    expect(again.state).toBe(state);
    expect(again.summary.outcome).toBe("stale");
  });

  it("never resurrects a chat deleted at a later version", () => {
    let state = createReplica();
    const old = pull([chat(1, { version: 3 })], 3);
    ({ state } = applyPull(state, pull([], 5, { deleted: [uuid(1)] }), 0));
    ({ state } = applyPull(state, old, 0, 0));
    expect(viewOf(state, 0)).toEqual([]);
  });

  it("ignores a pull that starts past the cursor", () => {
    const state = createReplica({ cursor: 3, epoch: "1.a" });
    const result = applyPull(state, pull([chat(1, { version: 9 })], 9), 0, 5);
    expect(result.summary.outcome).toBe("gap");
    expect(result.state).toBe(state);
  });

  it("keeps the old listing on screen until a reset's last page", () => {
    let state = createReplica();
    ({ state } = applyPull(state, pull([chat(1), chat(2)], 2), 0));
    ({ state } = applyPull(
      state,
      pull([chat(3)], 1, { reset: true, more: true }),
      0,
    ));
    expect(viewOf(state, 0).map((row) => row.id)).toEqual([uuid(2), uuid(1)]);
    const result = applyPull(state, pull([chat(1, { version: 2 })], 2), 0);
    expect(result.summary.replaced).toBe(true);
    expect(result.summary.deletedIds).toEqual([uuid(2)]);
    expect(viewOf(result.state, 0).map((row) => row.id)).toEqual([
      uuid(3),
      uuid(1),
    ]);
  });

  it("restarts from zero when the epoch changes under an incremental pull", () => {
    let state = createReplica();
    ({ state } = applyPull(state, pull([chat(1)], 1), 0));
    const result = applyPull(
      state,
      pull([chat(2, { version: 2 })], 2, { epoch: "1.b" }),
      0,
    );
    expect(result.summary.outcome).toBe("restart");
    expect(result.state.cursor).toBe(0);
    expect(viewOf(result.state, 0).map((row) => row.id)).toEqual([uuid(1)]);
    ({ state } = applyPull(
      result.state,
      pull([chat(2, { version: 1 })], 1, { epoch: "1.b" }),
      0,
    ));
    expect(viewOf(state, 0).map((row) => row.id)).toEqual([uuid(2)]);
  });

  it("drops a local chat once listed and overlays once satisfied", () => {
    let state = createReplica();
    state = addLocal(state, chat(1, { title: null }));
    state = setOverlay(state, uuid(1), { running: true }, "running", 1000, 0);
    expect(viewOf(state, 0)[0]?.running).toBe(true);
    ({ state } = applyPull(state, pull([chat(1)], 1), 10));
    expect(state.locals.size).toBe(0);
    expect(state.overlays.size).toBe(1);
    expect(viewOf(state, 10)[0]?.running).toBe(true);
    expect(viewOf(state, 1000)[0]?.running).toBe(false);
    ({ state } = applyPull(
      state,
      pull([chat(1, { version: 2, running: true })], 2),
      20,
    ));
    expect(state.overlays.size).toBe(0);
  });
});

describe("applySeed", () => {
  it("shows seeded rows, then the pull's", () => {
    let state = applySeed(createReplica(), [chat(1, { version: 7 })], 0);
    expect(viewOf(state, 0).map((row) => row.id)).toEqual([uuid(1)]);
    expect(state.cursor).toBe(0);
    ({ state } = applyPull(
      state,
      pull([chat(1, { version: 8, title: "Pulled" })], 8),
      0,
    ));
    expect(viewOf(state, 0)[0]?.title).toBe("Pulled");
  });

  it("ignores an older seed after a pull", () => {
    let state = createReplica();
    ({ state } = applyPull(
      state,
      pull([chat(1, { version: 8, title: "New" })], 8),
      0,
    ));
    state = applySeed(state, [chat(1, { version: 7, title: "Old" })], 0);
    expect(viewOf(state, 0)[0]?.title).toBe("New");
  });

  it("does not bring back a chat the replica no longer has", () => {
    const state = createReplica({ cursor: 20, epoch: "1.a" });
    const seeded = applySeed(state, [chat(1, { version: 5 })], 0);
    expect(seeded).toBe(state);
    expect(viewOf(seeded, 0)).toEqual([]);
  });

  it("removes a seeded chat when its tombstone arrives", () => {
    let state = createReplica({ cursor: 3, epoch: "1.a" });
    state = applySeed(state, [chat(1, { version: 9 })], 0);
    ({ state } = applyPull(state, pull([], 10, { deleted: [uuid(1)] }), 0));
    expect(viewOf(state, 0)).toEqual([]);
  });
});

describe("viewOf", () => {
  it("applies pending edits in order like the server", () => {
    let state = createReplica({ chats: [chat(1), chat(2), chat(3)] });
    const edits: SyncMutation[] = [
      {
        id: uuid(100),
        name: "chat.rename",
        args: { chatId: uuid(1), title: "  a\n  b  " },
      },
      {
        id: uuid(101),
        name: "chat.pin",
        args: { chatId: uuid(1), pinned: true },
      },
      { id: uuid(102), name: "chat.delete", args: { chatId: uuid(2) } },
      {
        id: uuid(103),
        name: "chat.archive",
        args: { chatId: uuid(3), archived: true },
      },
      {
        id: uuid(104),
        name: "chat.rename",
        args: { chatId: uuid(3), title: " " },
      },
    ];
    for (const edit of edits) {
      state = addPending(state, edit);
    }
    const view = viewOf(state, 0);
    expect(view.map((row) => [row.title, row.pinned, row.archived])).toEqual([
      ["a b", true, false],
      [null, false, true],
    ]);
    expect(normalizeTitle("x".repeat(200))).toHaveLength(120);
  });

  it("keeps identities for unchanged rows and lists", () => {
    let state = createReplica({ chats: [chat(1), chat(2)] });
    state = addPending(state, {
      id: uuid(100),
      name: "chat.read",
      args: { chatId: uuid(1) },
    });
    const first = viewOf(state, 0);
    expect(viewOf(state, 0, first)).toBe(first);
    const renamed = addPending(state, {
      id: uuid(101),
      name: "chat.rename",
      args: { chatId: uuid(2), title: "B" },
    });
    const second = viewOf(renamed, 0, first);
    expect(second).not.toBe(first);
    expect(second.find((row) => row.id === uuid(1))).toBe(
      first.find((row) => row.id === uuid(1)),
    );
  });
});

function randomMutation(
  random: () => number,
  id: string,
  chatId: string,
): SyncMutation {
  const roll = random();
  if (roll < 0.3) {
    const title = ` T ${Math.floor(random() * 9)} `;
    return { id, name: "chat.rename", args: { chatId, title } };
  }
  if (roll < 0.5) {
    return { id, name: "chat.pin", args: { chatId, pinned: random() < 0.5 } };
  }
  if (roll < 0.7) {
    const archived = random() < 0.5;
    return { id, name: "chat.archive", args: { chatId, archived } };
  }
  if (roll < 0.8) {
    return { id, name: "chat.delete", args: { chatId } };
  }
  return { id, name: "chat.read", args: { chatId } };
}

/** One tab's replica against the fake server, driven by a seeded PRNG. */
class Simulation {
  readonly random: () => number;
  readonly server = new FakeServer();
  state: ReplicaState = createReplica();
  now = 0;
  private nextId = 1;
  private nextMutation = 1;
  readonly delayed: { response: PullResponse; since: number }[] = [];
  /** Edits the server has not answered yet, oldest first. */
  readonly queue: SyncMutation[] = [];
  /** Confirmed, waiting for a pull that reaches the head. */
  readonly confirmed = new Set<string>();
  readonly pageSize: number;

  constructor(readonly seed: number) {
    this.random = prng(seed);
    this.pageSize = 1 + Math.floor(this.random() * 4);
  }

  pick<T>(items: readonly T[]): T | undefined {
    return items[Math.floor(this.random() * items.length)];
  }

  deliver(response: PullResponse, since: number) {
    this.state = applyPull(this.state, response, this.now, since).state;
    // At cursor c every deletion up to c has been seen: a listed chat
    // whose tombstone is at or below the cursor was resurrected.
    if (this.state.staging || this.state.epoch !== this.server.epoch) {
      return;
    }
    for (const id of this.state.chats.keys()) {
      const tombstone = this.server.tombstones.get(id);
      expect(
        tombstone === undefined || tombstone > this.state.cursor,
        `seed ${this.seed}: ${id} resurrected`,
      ).toBe(true);
    }
  }

  newChat() {
    const n = this.nextId++;
    this.server.change(chat(n));
  }

  remoteChange(step: number) {
    const id = this.pick([...this.server.rows.keys()]);
    const row = id ? this.server.rows.get(id) : undefined;
    if (row) {
      this.server.change({
        ...row,
        title: `Remote ${step}`,
        running: !row.running,
        contentVersion: row.contentVersion + 1,
      });
    }
  }

  remoteDelete() {
    const id = this.pick([...this.server.rows.keys()]);
    if (id) {
      this.server.remove(id);
    }
  }

  edit() {
    const id = this.pick([
      ...this.server.rows.keys(),
      ...this.state.locals.keys(),
    ]);
    if (id) {
      const mutationId = uuid(1_000_000 + this.nextMutation++);
      const mutation = randomMutation(this.random, mutationId, id);
      this.state = addPending(this.state, mutation);
      this.queue.push(mutation);
    }
  }

  /** The server answers the oldest queued edit, with a pull. */
  answer() {
    const mutation = this.queue.shift();
    if (!mutation) {
      return;
    }
    const refused = this.random() < 0.2 || !this.server.apply(mutation);
    const since = this.state.cursor;
    const response = this.server.pull(since, this.pageSize);
    this.deliver(response, since);
    if (refused || !response.more) {
      this.state = settlePending(this.state, new Set([mutation.id]));
    } else {
      // Kept until a pull reaches the head, as the engine does.
      this.queue.unshift(mutation);
      this.confirmed.add(mutation.id);
    }
  }

  pull() {
    const since = this.state.cursor;
    const response = this.server.pull(since, this.pageSize);
    if (this.random() < 0.3) {
      this.delayed.push({ response, since });
      return;
    }
    this.deliver(response, since);
    if (this.random() < 0.2) {
      this.deliver(response, since);
    }
  }

  deliverLate() {
    const index = Math.floor(this.random() * this.delayed.length);
    const late = this.delayed.splice(index, 1)[0];
    if (late) {
      this.deliver(late.response, late.since);
    }
  }

  reset() {
    const since = this.state.cursor;
    this.deliver(this.server.pull(since, this.pageSize, true), since);
  }

  localChat() {
    const local = chat(this.nextId++, { title: null, running: true });
    this.state = addLocal(this.state, local);
    if (this.random() < 0.7) {
      this.server.change(local);
    }
    const { now } = this;
    this.state = setOverlay(
      this.state,
      local.id,
      { running: true },
      "running",
      now + 5000,
      now,
    );
  }

  overlay() {
    const id = this.pick([...this.server.rows.keys()]);
    if (id) {
      const { now } = this;
      const patch = { title: "Overlay" };
      this.state = setOverlay(this.state, id, patch, "listed", now + 2000, now);
    }
  }

  step(step: number) {
    this.now += Math.floor(this.random() * 300);
    const actions: [number, () => void][] = [
      [0.2, () => this.newChat()],
      [0.3, () => this.remoteChange(step)],
      [0.35, () => this.remoteDelete()],
      [0.5, () => this.edit()],
      [0.6, () => this.answer()],
      [0.8, () => this.pull()],
      [0.88, () => this.deliverLate()],
      [0.92, () => this.reset()],
      [0.94, () => this.server.newEpoch()],
      [0.97, () => this.localChat()],
      [1, () => this.overlay()],
    ];
    const roll = this.random();
    actions.find(([threshold]) => roll < threshold)?.[1]();
  }

  /** Every edit answered, late pulls delivered, then pull to the head. */
  drain() {
    for (const mutation of this.queue.splice(0)) {
      if (!this.confirmed.has(mutation.id) && this.random() < 0.8) {
        this.server.apply(mutation);
      }
    }
    const all = new Set(this.state.pending.map((mutation) => mutation.id));
    this.state = settlePending(this.state, all);
    for (const late of this.delayed) {
      this.deliver(late.response, late.since);
    }
    this.now += 1_000_000;
    for (let guard = 0; guard < 1000; guard++) {
      const since = this.state.cursor;
      const response = this.server.pull(since, this.pageSize);
      this.deliver(response, since);
      const atHead =
        !response.more &&
        this.state.cursor === this.server.head &&
        !this.state.staging;
      if (atHead) {
        break;
      }
    }
    // Locals the server never listed are the tab's to remove (a failed
    // send); everything else must be exactly the server's.
    for (const id of this.state.locals.keys()) {
      this.state = removeLocal(this.state, id);
    }
  }
}

/*
 * Random interleavings: server changes (other devices), this tab's edits
 * (confirmed or refused at random), paged pulls delivered late, twice or
 * out of order, resets and epoch changes. Whatever happened, once nothing
 * is pending, overlays have expired and a pull reached the head, the view
 * is the server's rows.
 */
describe("convergence", () => {
  it("converges to the server's rows", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const sim = new Simulation(seed);
      for (let step = 0; step < 120; step++) {
        sim.step(step);
      }
      sim.drain();
      const view = viewOf(sim.state, sim.now);
      expect(view, `seed ${seed}`).toEqual(sim.server.sorted());
      // Late pulls of this epoch arriving now change nothing.
      for (const late of sim.delayed) {
        if (late.response.epoch === sim.server.epoch) {
          sim.deliver(late.response, late.since);
        }
      }
      expect(viewOf(sim.state, sim.now, view), `seed ${seed}`).toBe(view);
    }
  });
});
