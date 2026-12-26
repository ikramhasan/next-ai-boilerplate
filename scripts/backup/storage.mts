/*
 * One bucket (and prefix) over the S3 API: Cloudflare R2, RustFS, or any
 * store that speaks it. Uploads take a stream of unknown length and appear
 * whole or not at all.
 */
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import type { StorageConfig } from "./config.mts";

/** R2 wants every part but the last to be the same size; 10,000 at most. */
const PART_BYTES = 64 * 1024 * 1024;

export interface StoredObject {
  key: string;
  size: number;
  etag: string;
  modified: Date;
}

export class Store {
  readonly #client: S3Client;
  readonly #config: StorageConfig;
  readonly #signal: AbortSignal;

  constructor(config: StorageConfig, signal: AbortSignal) {
    this.#config = config;
    this.#signal = signal;
    this.#client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      // As in src/lib/storage/s3.ts: not every store takes the SDK's CRCs.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      requestHandler: { connectionTimeout: 10_000, socketTimeout: 300_000 },
    });
  }

  #at(key: string) {
    return { Bucket: this.#config.bucket, Key: this.#config.prefix + key };
  }

  get #options() {
    return { abortSignal: this.#signal };
  }

  /** Every object under a prefix, keys without the store's own prefix. */
  async list(prefix = ""): Promise<StoredObject[]> {
    const found: StoredObject[] = [];
    let token: string | undefined;
    do {
      const page = await this.#client.send(
        new ListObjectsV2Command({
          Bucket: this.#config.bucket,
          Prefix: this.#config.prefix + prefix,
          ContinuationToken: token,
        }),
        this.#options,
      );
      for (const object of page.Contents ?? []) {
        found.push({
          key: (object.Key ?? "").slice(this.#config.prefix.length),
          size: object.Size ?? 0,
          etag: object.ETag ?? "",
          modified: object.LastModified ?? new Date(),
        });
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return found;
  }

  /** An object's bytes, or null when there is no such object. */
  async get(key: string): Promise<{
    body: AsyncIterable<Uint8Array>;
    contentType: string | undefined;
    cacheControl: string | undefined;
  } | null> {
    try {
      const result = await this.#client.send(
        new GetObjectCommand(this.#at(key)),
        this.#options,
      );
      return {
        body: result.Body as unknown as AsyncIterable<Uint8Array>,
        contentType: result.ContentType,
        cacheControl: result.CacheControl,
      };
    } catch (error) {
      if (error instanceof Error && error.name === "NoSuchKey") {
        return null;
      }
      throw error;
    }
  }

  /**
   * Store a stream. When the source fails, or this process is told to stop,
   * nothing is stored under the key. Returns the bytes written.
   */
  async put(
    key: string,
    source: AsyncIterable<Uint8Array>,
    options: { contentType?: string; cacheControl?: string } = {},
  ): Promise<number> {
    const kind = {
      ContentType: options.contentType ?? "application/octet-stream",
      CacheControl: options.cacheControl,
    };
    let uploadId: string | undefined;
    const parts: { ETag: string | undefined; PartNumber: number }[] = [];
    let total = 0;
    const sendPart = async (body: Buffer) => {
      if (!uploadId) {
        const created = await this.#client.send(
          new CreateMultipartUploadCommand({ ...this.#at(key), ...kind }),
          this.#options,
        );
        uploadId = created.UploadId;
      }
      const PartNumber = parts.length + 1;
      const { ETag } = await this.#client.send(
        new UploadPartCommand({
          ...this.#at(key),
          UploadId: uploadId,
          PartNumber,
          Body: body,
          ContentLength: body.length,
        }),
        this.#options,
      );
      parts.push({ ETag, PartNumber });
    };
    try {
      let waiting: Uint8Array[] = [];
      let length = 0;
      for await (const piece of source) {
        waiting.push(piece);
        length += piece.length;
        total += piece.length;
        if (length >= PART_BYTES) {
          let all = Buffer.concat(waiting, length);
          for (; all.length >= PART_BYTES; all = all.subarray(PART_BYTES)) {
            await sendPart(all.subarray(0, PART_BYTES));
          }
          waiting = [all];
          length = all.length;
        }
      }
      const last = Buffer.concat(waiting, length);
      if (uploadId) {
        if (last.length > 0) {
          await sendPart(last);
        }
        await this.#client.send(
          new CompleteMultipartUploadCommand({
            ...this.#at(key),
            UploadId: uploadId,
            MultipartUpload: { Parts: parts },
          }),
          this.#options,
        );
      } else {
        await this.#client.send(
          new PutObjectCommand({
            ...this.#at(key),
            ...kind,
            Body: last,
            ContentLength: last.length,
          }),
          this.#options,
        );
      }
      return total;
    } catch (error) {
      if (uploadId) {
        // Without the signal: this must run when we are being stopped.
        await this.#client
          .send(
            new AbortMultipartUploadCommand({
              ...this.#at(key),
              UploadId: uploadId,
            }),
          )
          .catch(() => undefined);
      }
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.#client.send(
      new DeleteObjectCommand(this.#at(key)),
      this.#options,
    );
  }
}
