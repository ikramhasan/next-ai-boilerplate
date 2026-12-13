import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { modelPrice } from "@/db/schema/model-price";

// A provider name unique to this run, so reruns and real rows never collide.
const provider = `integration-test-${crypto.randomUUID()}`;

afterAll(async () => {
  await db.delete(modelPrice).where(eq(modelPrice.provider, provider));
  await closeDb();
});

describe("database", () => {
  it("round-trips a model_price row through Drizzle", async () => {
    const fetchedAt = new Date("2026-12-01T00:00:00Z");
    const [inserted] = await db
      .insert(modelPrice)
      .values({
        provider,
        modelId: "test-model",
        pricing: { inputPerMTok: 3, outputPerMTok: 15 },
        source: "integration-test",
        etag: '"v1"',
        fetchedAt,
      })
      .returning();

    expect(inserted).toBeDefined();
    // Postgres 18's uuidv7(): version nibble 7, RFC 4122 variant.
    expect(inserted?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(inserted?.createdAt).toBeInstanceOf(Date);
    expect(inserted?.fetchedAt.toISOString()).toBe(fetchedAt.toISOString());

    const [row] = await db
      .select()
      .from(modelPrice)
      .where(eq(modelPrice.provider, provider));
    expect(row?.pricing).toEqual({ inputPerMTok: 3, outputPerMTok: 15 });
    expect(row?.modelId).toBe("test-model");
  });

  it("upserts on (provider, model_id) and bumps updated_at", async () => {
    const [before] = await db
      .select()
      .from(modelPrice)
      .where(eq(modelPrice.provider, provider));

    const [after] = await db
      .insert(modelPrice)
      .values({
        provider,
        modelId: "test-model",
        pricing: { inputPerMTok: 4 },
        source: "integration-test",
        etag: '"v2"',
        fetchedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [modelPrice.provider, modelPrice.modelId],
        set: {
          pricing: sql`excluded.pricing`,
          etag: sql`excluded.etag`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      })
      .returning();

    expect(after?.id).toBe(before?.id);
    expect(after?.pricing).toEqual({ inputPerMTok: 4 });
    expect(after?.etag).toBe('"v2"');
    expect(after?.updatedAt.getTime()).toBeGreaterThan(
      before?.updatedAt.getTime() ?? Number.POSITIVE_INFINITY,
    );
  });
});
