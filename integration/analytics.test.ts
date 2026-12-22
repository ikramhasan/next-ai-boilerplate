import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { asc, eq, sql } from "drizzle-orm";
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
import { analyticsOutbox } from "@/db/schema/analytics";
import { user } from "@/db/schema/auth";
import { billingAllowance } from "@/db/schema/billing";
import { deliverOutbox, queueBillingEvent } from "@/lib/analytics/outbox";
import { externalIdOf, type PlanChoice } from "@/lib/billing/plans";
import { addMonths, type SubscriptionSnapshot } from "@/lib/billing/state";
import { applySnapshot } from "@/lib/billing/sync";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

const target = vi.hoisted(() => ({ host: "", on: true }));
vi.mock("@/lib/analytics/config", () => ({
  analyticsConfig: () =>
    target.on ? { key: "phc_test", host: target.host } : null,
  analyticsApi: () => ({ host: target.host, key: "phx_test", projectId: "7" }),
}));

/*
 * What must reach the analytics provider: billing events stored with the
 * change they describe, and the deletion of a person. The provider is a
 * local server that can be told to fail.
 */

interface Received {
  url: string | undefined;
  authorization: string | undefined;
  body: {
    batch?: { event: string; uuid: string; properties: { revenue?: number } }[];
    distinct_ids?: string[];
    delete_events?: boolean;
    delete_recordings?: boolean;
  };
}

let server: Server;
let status = 200;
let received: Received[] = [];
const userIds: string[] = [];

const START = new Date("2032-03-10T08:00:00.000Z");
const PRO: PlanChoice = { plan: "pro", interval: "month" };
const PRO_YEARLY: PlanChoice = { plan: "pro", interval: "year" };

async function seedUser(label: string): Promise<string> {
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

function snapshot(
  userId: string,
  choice: PlanChoice,
  change: Partial<SubscriptionSnapshot> = {},
): SubscriptionSnapshot {
  return {
    id: `sub_${userId}`,
    status: "active",
    productId: "prod",
    externalId: externalIdOf(choice),
    customerId: "cust",
    userId,
    currentPeriodStart: START,
    currentPeriodEnd: addMonths(START, choice.interval === "year" ? 12 : 1),
    canceledAt: null,
    lastTransaction: { id: "tx", status: "paid", periodStart: START },
    ...change,
  };
}

const apply = (value: SubscriptionSnapshot, at = START) =>
  applySnapshot(value, new Date(Date.now() + 60_000), at);

/** Half way through the month that begins at `START`. */
const HALF = new Date((START.getTime() + addMonths(START, 1).getTime()) / 2);

const queued = (userId: string) =>
  db
    .select()
    .from(analyticsOutbox)
    .where(eq(analyticsOutbox.distinctId, userId))
    .orderBy(asc(analyticsOutbox.id));

const eventsOf = async (userId: string) =>
  (await queued(userId)).map((row) => [
    row.event,
    row.properties.revenue ?? null,
  ]);

const makeDue = () =>
  db.update(analyticsOutbox).set({ nextAttemptAt: sql`now()` });

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        url: request.url,
        authorization: request.headers.authorization,
        body: JSON.parse(Buffer.concat(chunks).toString()),
      });
      response.writeHead(status).end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  target.host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  status = 200;
  received = [];
  target.on = true;
  await db.delete(analyticsOutbox);
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await db.delete(analyticsOutbox);
  await new Promise((resolve) => server.close(resolve));
  await closeDb();
});

describe("billing events", () => {
  it("are told once, however often a subscription is synced", async () => {
    const id = await seedUser("once");
    await apply(snapshot(id, PRO));
    await apply(snapshot(id, PRO));
    expect(await eventsOf(id)).toEqual([
      ["subscription_started", null],
      ["plan_month_paid", 10_000],
    ]);
    expect((await queued(id))[0]?.properties.$set).toEqual({
      plan: "pro",
      plan_interval: "month",
    });
  });

  it("count a yearly plan by the month, not by the payment", async () => {
    const id = await seedUser("yearly");
    await apply(snapshot(id, PRO_YEARLY));
    expect(await eventsOf(id)).toContainEqual(["plan_month_paid", 8333]);
  });

  it("take a refunded month back", async () => {
    const id = await seedUser("refund");
    await apply(snapshot(id, PRO));
    await db.delete(analyticsOutbox);
    const refunded = snapshot(id, PRO, {
      lastTransaction: { id: "tx", status: "refunded", periodStart: START },
    });
    await apply(refunded);
    await apply(refunded);
    expect(await eventsOf(id)).toEqual([["plan_month_shortened", -10_000]]);
  });

  it("count an upgrade, and an end at once, by the time left", async () => {
    const id = await seedUser("prorated");
    await apply(snapshot(id, { plan: "plus", interval: "month" }));
    await apply(snapshot(id, PRO), HALF);
    await apply(snapshot(id, PRO, { status: "canceled" }), HALF);
    expect(await eventsOf(id)).toEqual([
      ["subscription_started", null],
      ["plan_month_paid", 2000],
      ["subscription_upgraded", null],
      ["plan_month_upgraded", 4000],
      ["subscription_ended", null],
      ["plan_month_shortened", -5000],
    ]);
    // Only the payment is a payment of the subscription.
    const named = (await queued(id)).filter(
      (row) => row.properties.subscription_id,
    );
    expect(named.map((row) => row.event)).toEqual(["plan_month_paid"]);
  });

  it("count a second upgrade as the admin figures do", async () => {
    const id = await seedUser("twice");
    const third = (n: number) =>
      new Date(
        START.getTime() +
          ((addMonths(START, 1).getTime() - START.getTime()) * n) / 3,
      );
    await apply(snapshot(id, { plan: "plus", interval: "month" }));
    await apply(snapshot(id, PRO), third(1));
    await apply(snapshot(id, { plan: "max", interval: "month" }), third(2));
    const cents = (await eventsOf(id)).reduce(
      (sum, [, value]) => sum + Number(value ?? 0),
      0,
    );
    // Plus for a third, then the last plan: how `paidMonths` reads the row.
    expect(cents).toBe(Math.round(2000 / 3 + (20_000 * 2) / 3));
  });

  it("use the list price for a month stored without one", async () => {
    const id = await seedUser("old-row");
    await apply(snapshot(id, PRO));
    await db
      .update(billingAllowance)
      .set({ mrrCents: null })
      .where(eq(billingAllowance.userId, id));
    await apply(snapshot(id, PRO, { status: "canceled" }), HALF);
    expect(await eventsOf(id)).toContainEqual(["plan_month_shortened", -5000]);
  });

  it("do not pay twice for a month a new period cut short", async () => {
    const id = await seedUser("restart");
    await apply(snapshot(id, PRO));
    await apply(
      snapshot(id, PRO_YEARLY, {
        currentPeriodStart: HALF,
        currentPeriodEnd: addMonths(HALF, 12),
        lastTransaction: { id: "tx2", status: "paid", periodStart: HALF },
      }),
      HALF,
    );
    const revenue = (await eventsOf(id)).reduce(
      (sum, [, cents]) => sum + Number(cents ?? 0),
      0,
    );
    expect(revenue).toBe(5000 + 8333);
  });

  it("roll back with the change they describe", async () => {
    const id = await seedUser("rollback");
    await expect(
      db.transaction(async (tx) => {
        await queueBillingEvent(tx, id, "subscription_started", {
          product: "pro",
          interval: "month",
        });
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    expect(await queued(id)).toEqual([]);
  });

  it("are not stored while analytics is off", async () => {
    target.on = false;
    const id = await seedUser("off");
    await apply(snapshot(id, PRO));
    expect(await queued(id)).toEqual([]);
  });
});

describe("delivery", () => {
  it("keeps what the provider refused and sends it again, same id", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const id = await seedUser("retry");
    await apply(snapshot(id, PRO));
    status = 503;
    expect(await deliverOutbox()).toBe(0);
    const waiting = await queued(id);
    expect(waiting).toHaveLength(2);
    expect(waiting.every((row) => row.attempts === 1)).toBe(true);
    // Not due yet: nothing is asked again at once.
    expect(await deliverOutbox()).toBe(0);
    expect(received).toHaveLength(1);

    status = 200;
    await makeDue();
    expect(await deliverOutbox()).toBe(2);
    expect(await queued(id)).toEqual([]);
    const ids = received.map((request) =>
      request.body.batch?.map((event) => event.uuid).toSorted(),
    );
    expect(ids[0]).toEqual(ids[1]);
    expect(received[1]?.url).toBe("/batch/");
  });
});

describe("a deleted account", () => {
  it("is deleted at the provider, and its unsent events never go", async () => {
    const id = await seedUser("deleted");
    await apply(snapshot(id, PRO));
    await db.delete(user).where(eq(user.id, id));
    const rows = await queued(id);
    expect(rows.map((row) => row.kind)).toEqual(["delete-person"]);
    // Not at once: events already on their way would bring the person back.
    expect(await deliverOutbox()).toBe(0);
    expect(received).toEqual([]);

    await makeDue();
    expect(await deliverOutbox()).toBe(1);
    expect(received).toEqual([
      {
        url: "/api/projects/7/persons/bulk_delete/",
        authorization: "Bearer phx_test",
        body: {
          distinct_ids: [id],
          delete_events: true,
          delete_recordings: true,
        },
      },
    ]);
    expect(await queued(id)).toEqual([]);
  });

  it("waits while analytics is off", async () => {
    const id = await seedUser("later");
    await db.delete(user).where(eq(user.id, id));
    await makeDue();
    target.on = false;
    expect(await deliverOutbox()).toBe(0);
    expect(await queued(id)).toHaveLength(1);
  });
});
