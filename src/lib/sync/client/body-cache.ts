import type { ChatBody } from "@/lib/sync/protocol";

/*
 * The chat bodies a tab keeps in memory: the most recently used ones, at
 * most `limit`, independent of what IndexedDB keeps. A body never goes
 * back to an older `contentVersion`.
 */

const MAX_MEMORY_BODIES = 30;

export class BodyCache {
  private bodies = new Map<string, ChatBody>();

  constructor(private readonly limit = MAX_MEMORY_BODIES) {}

  /** The body, marked as just used. */
  get(id: string): ChatBody | undefined {
    const body = this.bodies.get(id);
    if (body) {
      this.bodies.delete(id);
      this.bodies.set(id, body);
    }
    return body;
  }

  has(id: string): boolean {
    return this.bodies.has(id);
  }

  /** Keeps `body` unless a newer one is kept; returns the one kept. */
  put(body: ChatBody): ChatBody {
    const id = body.chat.id;
    const existing = this.bodies.get(id);
    const kept =
      existing && existing.chat.contentVersion > body.chat.contentVersion
        ? existing
        : body;
    this.bodies.delete(id);
    this.bodies.set(id, kept);
    while (this.bodies.size > this.limit) {
      const oldest = this.bodies.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.bodies.delete(oldest);
    }
    return kept;
  }

  delete(id: string) {
    this.bodies.delete(id);
  }

  clear() {
    this.bodies.clear();
  }

  /** Ids, most recently used first. */
  idsByRecency(): string[] {
    return [...this.bodies.keys()].reverse();
  }

  /** The cached version, without marking it used. */
  versionOf(id: string): number | undefined {
    return this.bodies.get(id)?.chat.contentVersion;
  }
}
