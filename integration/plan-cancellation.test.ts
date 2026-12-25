import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { billingSubscription } from "@/db/schema/billing";
import { planCancellation } from "@/db/schema/plan-cancellation";
import { getAdminCancellations } from "@/lib/admin/cancellations";
import * as analytics from "@/lib/analytics/server";
import type { AdminContext } from "@/lib/auth/session";
import { getBackend } from "@/lib/billing/backend";
import type { CancelAnswer } from "@/lib/billing/cancel-answer";
import { BillingUpstreamError } from "@/lib/billing/errors";
import {
  cancelPlan,
  confirmCheckout,
  getSubscriptionView,
  resumePlan,
  startCheckout,
} from "@/lib/billing/manage";
import { mockCalls, resetBillingMock } from "@/lib/billing/mock-backend";
import {
  payMockCheckout,
  stepMockSubscription,
} from "@/lib/billing/mock-controls";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * Why people cancel, against the real database and the mock provider: the
 * answer is kept beside the cancellation and never in its way, a resumed
 * one is marked and the next gets its own, it goes with the account, and
 * its text reaches neither the log nor analytics.
 */

const NONE: CancelAnswer = { reasons: [], comment: null };
const DEAR: CancelAnswer = { reasons: ["price"], comment: "Too dear for me" };
const SLOW: CancelAnswer = { reasons: ["reliability"], comment: null };

const userIds: string[] = [];
const track = vi.spyOn(analytics, "track");

async function subscriber(label: string): Promise<string> {
  const email = uniqueEmail(label);
  const [row] = await db
    .insert(user)
    .values({ name: label, email, emailVerified: true })
    .returning({ id: user.id });
  const id = row?.id ?? "";
  userIds.push(id);
  const url = await startCheckout(
    { id, email },
    { plan: "plus", interval: "month" },
  );
  const checkout =
    new URL(url, "http://localhost").searchParams.get("checkout") ?? "";
  await payMockCheckout(id, checkout);
  expect(await confirmCheckout(id, checkout)).toBe("active");
  return id;
}

const answers = (userId: string) =>
  db
    .select()
    .from(planCancellation)
    .where(eq(planCancellation.userId, userId))
    .orderBy(asc(planCancellation.id));

const state = async (userId: string) =>
  (await getSubscriptionView(userId))?.state;

beforeEach(() => {
  resetBillingMock();
  track.mockClear();
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("the answer to why a plan was cancelled", () => {
  it("is kept with the plan it was about", async () => {
    const who = await subscriber("why");
    await cancelPlan(who, DEAR);
    expect(await state(who)).toBe("ending");
    expect(await answers(who)).toMatchObject([
      { ...DEAR, plan: "plus", interval: "month", resumedAt: null },
    ]);
  });

  it("is not asked for: without one the plan is cancelled all the same", async () => {
    const who = await subscriber("silent");
    await cancelPlan(who, NONE);
    expect(await state(who)).toBe("ending");
    expect(await answers(who)).toEqual([]);
    expect(track).not.toHaveBeenCalled();
  });

  it("is kept for a plan that ends at once", async () => {
    const who = await subscriber("failed");
    await stepMockSubscription(who, "fail-payment");
    await cancelPlan(who, DEAR);
    expect(await getSubscriptionView(who)).toBeNull();
    expect(await answers(who)).toMatchObject([DEAR]);
  });

  it("stays when the plan is resumed, and cancelling again has its own", async () => {
    const who = await subscriber("again");
    await cancelPlan(who, DEAR);
    await resumePlan(who);
    expect(await state(who)).toBe("active");
    expect((await answers(who))[0]?.resumedAt).toBeInstanceOf(Date);

    // Without an answer this time: the old one does not stand for it.
    await cancelPlan(who, NONE);
    expect((await answers(who)).map((row) => row.resumedAt !== null)).toEqual([
      true,
    ]);
    await resumePlan(who);
    await cancelPlan(who, SLOW);
    const rows = await answers(who);
    expect(rows).toMatchObject([DEAR, { ...SLOW, resumedAt: null }]);
    expect(rows[0]?.resumedAt).toBeInstanceOf(Date);
  });

  it("is replaced when the same cancellation is sent again", async () => {
    const who = await subscriber("twice");
    await cancelPlan(who, DEAR);
    await cancelPlan(who, SLOW);
    // Nothing said the second time takes nothing back.
    await cancelPlan(who, NONE);
    expect(await answers(who)).toMatchObject([SLOW]);
    expect(track).toHaveBeenCalledTimes(1);
    expect(
      mockCalls().filter((call) => call.startsWith("cancel:")),
    ).toHaveLength(1);
  });

  it("is not kept when the provider refused the cancellation", async () => {
    const who = await subscriber("refused");
    // Only the cancellation: what the provider says afterwards is heard.
    const refused = vi
      .spyOn(getBackend(), "cancel")
      .mockRejectedValueOnce(
        new BillingUpstreamError("Creem (mock) said no.", { retryable: false }),
      );
    await expect(cancelPlan(who, DEAR)).rejects.toBeInstanceOf(
      BillingUpstreamError,
    );
    refused.mockRestore();
    expect(await state(who)).toBe("active");
    expect(await answers(who)).toEqual([]);
  });

  it.each([
    ["at the period's end", false],
    ["at once", true],
  ])(
    "is kept when the provider ended the plan %s but its answer was lost",
    async (_, failed) => {
      const who = await subscriber("timeout");
      if (failed) {
        await stepMockSubscription(who, "fail-payment");
      }
      const backend = getBackend();
      const cancel = backend.cancel.bind(backend);
      const lost = vi
        .spyOn(backend, "cancel")
        .mockImplementationOnce(async (...args) => {
          await cancel(...args);
          throw new BillingUpstreamError("Creem (mock) timed out.", {
            retryable: true,
          });
        });
      await cancelPlan(who, DEAR);
      lost.mockRestore();
      expect(await state(who)).toBe(failed ? undefined : "ending");
      expect(await answers(who)).toMatchObject([DEAR]);
    },
  );

  it("does not stop the cancellation when it cannot be saved, nor reach the log", async () => {
    const who = await subscriber("unsaved");
    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Past the action's own checks: the column refuses it.
    const text = "secretword ".repeat(200);
    await cancelPlan(who, { reasons: ["price"], comment: text });
    const logged = loud.mock.calls
      .flat()
      .map((part) => (part instanceof Error ? part.stack : String(part)))
      .join("\n");
    loud.mockRestore();
    expect(await state(who)).toBe("ending");
    expect(await answers(who)).toEqual([]);
    expect(logged).toContain("answer was not saved (23514)");
    expect(logged).not.toContain("secretword");
    expect(track).not.toHaveBeenCalled();
  });

  it("tells analytics what was picked, never what was written", async () => {
    const who = await subscriber("event");
    await cancelPlan(who, DEAR);
    expect(track.mock.calls).toEqual([
      [
        who,
        "cancel_reason_given",
        {
          product: "plus",
          interval: "month",
          reasons: ["price"],
          commented: true,
        },
      ],
    ]);
  });

  it("goes with the account", async () => {
    const who = await subscriber("gone");
    await cancelPlan(who, DEAR);
    await db.delete(user).where(eq(user.id, who));
    expect(await answers(who)).toEqual([]);
  });
});

describe("the admin's list", () => {
  it("refuses a context the session did not issue", async () => {
    await expect(
      getAdminCancellations(
        { user: { id: "x", isAdmin: true } } as unknown as AdminContext,
        { firstDay: "2026-01-01", lastDay: "2026-01-02" },
        1,
      ),
    ).rejects.toThrow();
  });

  it("counts and lists the range's answers of this billing source", async () => {
    const session = await import("@/lib/auth/session");
    const gate = vi
      .spyOn(session, "assertAdmin")
      .mockImplementation(() => undefined);
    // Days no other test uses.
    const at = (day: string) => new Date(`${day}T12:00:00Z`);
    const list = (firstDay: string, lastDay: string, page = 1) =>
      getAdminCancellations({} as AdminContext, { firstDay, lastDay }, page);
    const ids: string[] = [];
    for (const [label, day, answer] of [
      ["list-a", "2043-03-01", DEAR],
      [
        "list-b",
        "2043-03-02",
        { reasons: ["price", "quality"], comment: null },
      ],
      ["list-c", "2043-03-05", SLOW],
    ] as const) {
      const id = await subscriber(label);
      await cancelPlan(id, { ...answer, reasons: [...answer.reasons] });
      await db
        .update(planCancellation)
        .set({ createdAt: at(day) })
        .where(eq(planCancellation.userId, id));
      ids.push(id);
    }
    await resumePlan(ids[1] ?? "");

    const both = await list("2043-03-01", "2043-03-02");
    expect(both).toMatchObject({ total: 2, page: 1, pageCount: 1 });
    expect(both.reasons).toEqual([
      { reason: "price", count: 2 },
      { reason: "quality", count: 1 },
    ]);
    expect(both.rows.map((row) => [row.user.id, row.resumed])).toEqual([
      [ids[1], true],
      [ids[0], false],
    ]);
    expect(both.rows[1]?.comment).toBe(DEAR.comment);
    // A page past the end is the last one.
    expect((await list("2043-03-01", "2043-03-05", 9)).page).toBe(1);

    // Another store's subscriptions are not this deployment's.
    await db
      .update(billingSubscription)
      .set({ source: "test" })
      .where(and(eq(billingSubscription.userId, ids[2] ?? "")));
    expect(await list("2043-03-05", "2043-03-05")).toMatchObject({
      total: 0,
      rows: [],
      reasons: [],
    });
    gate.mockRestore();
  });
});
