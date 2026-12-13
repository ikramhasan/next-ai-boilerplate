import "server-only";
import { Readable } from "node:stream";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/env";
import type { StorageKey, StoragePrefix } from "@/lib/storage/keys";

/*
 * Object storage over the S3 API. Configured only from `env`, so the same
 * code talks to RustFS locally and Cloudflare R2 in production: a custom
 * endpoint, path-style addressing, and region `auto` for R2.
 *
 * Every function takes a `StorageKey`/`StoragePrefix` built by
 * `@/lib/storage/keys`, never a raw string (see that file for why).
 */

const client = new S3Client({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
  // Newer SDKs add CRC checksums to every upload by default, which S3-compatible
  // stores do not all accept. Only send them where the API requires one.
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});

const bucket = env.S3_BUCKET;

type ObjectBody = Uint8Array | Readable | ReadableStream<Uint8Array>;

export type PutObjectInput = {
  key: StorageKey;
  body: ObjectBody;
  contentType: string;
  /** Byte length of `body`. Required: S3 rejects streams of unknown size. */
  contentLength: number;
  cacheControl?: string;
};

/** Upload an object, replacing any object with the same key. */
export async function putObject(input: PutObjectInput): Promise<void> {
  const body =
    input.body instanceof ReadableStream
      ? Readable.fromWeb(input.body as NodeWebReadableStream<Uint8Array>)
      : input.body;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: input.key,
      Body: body,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
      CacheControl: input.cacheControl,
    }),
  );
}

export type StoredObject = {
  /** Read it once; pass straight to `new Response(body)` to stream it. */
  body: ReadableStream<Uint8Array>;
  contentType: string | undefined;
  contentLength: number | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
};

/** Stream an object and its metadata, or `null` if it does not exist. */
export async function getObject(key: StorageKey): Promise<StoredObject | null> {
  try {
    const result = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (!result.Body) {
      return null;
    }
    return {
      body: result.Body.transformToWebStream(),
      contentType: result.ContentType,
      contentLength: result.ContentLength,
      etag: result.ETag,
      lastModified: result.LastModified,
    };
  } catch (error) {
    if (error instanceof NoSuchKey) {
      return null;
    }
    throw error;
  }
}

/** Delete one object. Succeeds if it is already gone. */
export async function deleteObject(key: StorageKey): Promise<void> {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/**
 * Delete every object under a prefix (e.g. all of a user's attachments).
 * Returns how many objects were deleted.
 */
export async function deletePrefix(prefix: StoragePrefix): Promise<number> {
  let deleted = 0;
  let continuationToken: string | undefined;
  do {
    // Up to 1000 keys per page, the most one DeleteObjects call accepts.
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }),
    );
    const keys = (page.Contents ?? []).flatMap((object) =>
      object.Key ? [{ Key: object.Key }] : [],
    );
    if (keys.length > 0) {
      const result = await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: keys, Quiet: true },
        }),
      );
      const failed = result.Errors ?? [];
      if (failed.length > 0) {
        throw new Error(
          `Failed to delete ${failed.length} object(s) under ${prefix}: ${failed[0]?.Code ?? "unknown error"}`,
        );
      }
      deleted += keys.length;
    }
    continuationToken = page.IsTruncated
      ? page.NextContinuationToken
      : undefined;
  } while (continuationToken);
  return deleted;
}

export type PresignGetOptions = {
  /** Lifetime of the URL in seconds. Default 300 (5 minutes), max 3600. */
  expiresIn?: number;
  /**
   * Make the browser download the object under this name (e.g. the user's
   * original filename). Omit to let the browser display it inline.
   */
  filename?: string;
};

const MAX_PRESIGN_SECONDS = 3600;

/** A short-lived URL that lets whoever holds it download one object. */
export async function presignGetUrl(
  key: StorageKey,
  options: PresignGetOptions = {},
): Promise<string> {
  const expiresIn = options.expiresIn ?? 300;
  if (expiresIn <= 0 || expiresIn > MAX_PRESIGN_SECONDS) {
    throw new RangeError(
      `expiresIn must be between 1 and ${MAX_PRESIGN_SECONDS} seconds.`,
    );
  }
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentDisposition:
        options.filename === undefined
          ? undefined
          : attachmentDisposition(options.filename),
    }),
    { expiresIn },
  );
}

/**
 * `Content-Disposition: attachment` for any filename: an ASCII fallback for
 * old clients plus the exact name, percent-encoded (RFC 6266 / RFC 5987).
 */
function attachmentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
