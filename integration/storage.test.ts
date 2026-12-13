import { afterAll, describe, expect, it } from "vitest";
import { attachmentsPrefix, newAttachmentKey } from "@/lib/storage/keys";
import {
  deleteObject,
  deletePrefix,
  getObject,
  presignGetUrl,
  putObject,
} from "@/lib/storage/s3";

// A user id unique to this run keeps the test's objects under its own prefix.
const userId = `itest-${crypto.randomUUID()}`;

afterAll(async () => {
  await deletePrefix(attachmentsPrefix(userId));
});

const encoder = new TextEncoder();

describe("object storage", () => {
  it("puts, reads, presigns and deletes an object", async () => {
    const key = newAttachmentKey(userId);
    const body = encoder.encode("hello from the integration suite");

    await putObject({
      key,
      body,
      contentType: "text/plain",
      contentLength: body.byteLength,
    });

    const stored = await getObject(key);
    expect(stored).not.toBeNull();
    expect(stored?.contentType).toBe("text/plain");
    expect(stored?.contentLength).toBe(body.byteLength);
    expect(await new Response(stored?.body).text()).toBe(
      "hello from the integration suite",
    );

    const url = await presignGetUrl(key, {
      expiresIn: 60,
      filename: "Résumé (final).txt",
    });
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("hello from the integration suite");
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename=\"R_sum_ (final).txt\"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%28final%29.txt",
    );

    await deleteObject(key);
    expect(await getObject(key)).toBeNull();
    // A presigned URL stops working once the object is gone.
    expect((await fetch(url)).status).toBe(404);
  });

  it("uploads from a web stream", async () => {
    const key = newAttachmentKey(userId);
    const chunks = ["streamed ", "in ", "chunks"];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    await putObject({
      key,
      body: stream,
      contentType: "text/plain",
      contentLength: encoder.encode(chunks.join("")).byteLength,
    });

    const stored = await getObject(key);
    expect(await new Response(stored?.body).text()).toBe("streamed in chunks");
  });

  it("deletes everything under a prefix", async () => {
    const keys = [1, 2, 3].map(() => newAttachmentKey(userId));
    for (const key of keys) {
      await putObject({
        key,
        body: encoder.encode(key),
        contentType: "text/plain",
        contentLength: encoder.encode(key).byteLength,
      });
    }

    // Also counts the object left by the stream test.
    expect(await deletePrefix(attachmentsPrefix(userId))).toBe(4);
    for (const key of keys) {
      expect(await getObject(key)).toBeNull();
    }
    expect(await deletePrefix(attachmentsPrefix(userId))).toBe(0);
  });

  it("rejects presigned URLs that outlive the maximum", async () => {
    await expect(
      presignGetUrl(newAttachmentKey(userId), { expiresIn: 7200 }),
    ).rejects.toThrow(RangeError);
  });
});
