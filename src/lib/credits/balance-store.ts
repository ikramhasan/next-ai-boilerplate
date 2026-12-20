import type { CreditMeterBalance } from "./meter-state";
import type { CreditOffer } from "./plan";

/*
 * The signed-in user's credit balance on the client, shared by every copy
 * of the credit meter (the sidebar renders one, the phone sheet mounts
 * another). Seeded by the server's render, refreshed from `/api/credits`.
 * Created per `ChatAppProvider` mount, never module state, so a server
 * render never shares it between users.
 */

function isBalance(value: unknown): value is CreditMeterBalance {
  const body = value as Partial<CreditMeterBalance> | null;
  return (
    typeof body?.grantedMicros === "number" &&
    typeof body.usedMicros === "number" &&
    typeof body.remainingMicros === "number"
  );
}

export class CreditBalanceStore {
  private balance: CreditMeterBalance | null = null;
  private seededFrom: CreditMeterBalance | null = null;
  private readonly listeners = new Set<() => void>();
  // Only the latest request may set the balance (responses can cross).
  private latest = 0;
  // A refetch asked for while no meter was showing (the phone sheet is
  // closed): done when one mounts, so it never starts from a stale value.
  private missed = false;
  // What this user is offered for more credits (the meter's server
  // render says).
  private offer: CreditOffer = null;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = (): CreditMeterBalance | null => this.balance;

  /** What the user is offered for more credits (null until a meter says). */
  readonly creditOffer = (): CreditOffer => this.offer;

  /** The server's word on it, from the meter's render. */
  seedOffer(offer: CreditOffer) {
    if (offer !== this.offer) {
      this.offer = offer;
      this.notify();
    }
  }

  /**
   * The server's value for this render. Every copy of the meter passes the
   * same object, so only a new server render (a router refresh) replaces
   * what was fetched since.
   */
  seed(initial: CreditMeterBalance) {
    if (initial !== this.seededFrom) {
      this.seededFrom = initial;
      this.set(initial);
    }
    if (this.missed) {
      this.missed = false;
      this.refresh();
    }
  }

  /**
   * Refetch when online. Before any meter has mounted (seeded) it only
   * remembers to, so a page without a meter (the storyboard) never fetches.
   */
  async refresh(): Promise<void> {
    if (this.seededFrom === null) {
      this.missed = true;
      return;
    }
    if (!navigator.onLine) {
      return;
    }
    const request = ++this.latest;
    try {
      const response = await fetch("/api/credits", { cache: "no-store" });
      const body: unknown = response.ok ? await response.json() : null;
      if (request === this.latest && isBalance(body)) {
        this.set(body);
      }
    } catch {
      // Offline or signed out: keep what is shown; the next event retries.
    }
  }

  private set(next: CreditMeterBalance) {
    this.balance = next;
    this.notify();
  }

  private notify() {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
