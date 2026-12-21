import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Optional variables are unset explicitly so the shell's values never leak in.
const valid: Record<string, string | undefined> = {
  DATABASE_URL: "postgres://app:app@127.0.0.1:54329/app",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
  S3_ENDPOINT: "http://127.0.0.1:54330",
  S3_ACCESS_KEY_ID: "access",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_BUCKET: "app-private",
  DOCUMENT_CONVERTER_URL: "http://127.0.0.1:54334",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "54332",
  EMAIL_FROM: "App <no-reply@localhost>",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TOOL_APPROVAL_SECRET: "y".repeat(32),
  AI_MOCK: "true",
  ANTHROPIC_API_KEY: undefined,
  TINYFISH_API_KEY: undefined,
  COMPOSIO_API_KEY: undefined,
  COMPOSIO_MOCK: undefined,
  GOOGLE_CLIENT_ID: undefined,
  GOOGLE_CLIENT_SECRET: undefined,
  WORKFLOW_POSTGRES_ENCRYPTION_KEYS: undefined,
  TRUST_CLOUDFLARE_PROXY: undefined,
  PORT: undefined,
  S3_REGION: undefined,
  S3_FORCE_PATH_STYLE: undefined,
};

async function loadEnv(overrides: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [name, value] of Object.entries({ ...valid, ...overrides })) {
    vi.stubEnv(name, value);
  }
  const { env } = await import("@/env");
  return env;
}

describe("env", () => {
  beforeEach(() => {
    // Keep validation errors out of the test output.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("parses a complete development environment", async () => {
    const env = await loadEnv({});
    expect(env.SMTP_PORT).toBe(54_332);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.S3_REGION).toBe("auto");
    expect(env.TRUST_CLOUDFLARE_PROXY).toBeUndefined();
  });

  it("refuses to fall back to the mock model without an API key", async () => {
    await expect(loadEnv({ AI_MOCK: undefined })).rejects.toThrow();
    await expect(loadEnv({ AI_MOCK: "false" })).rejects.toThrow();
    const env = await loadEnv({
      AI_MOCK: "false",
      ANTHROPIC_API_KEY: "sk",
      TINYFISH_API_KEY: "tf",
    });
    expect(env.AI_MOCK).toBe(false);
  });

  it("refuses to fall back to fixture web results without a TinyFish key", async () => {
    await expect(
      loadEnv({ AI_MOCK: "false", ANTHROPIC_API_KEY: "sk" }),
    ).rejects.toThrow();
  });

  it("requires Google credentials in pairs", async () => {
    await expect(loadEnv({ GOOGLE_CLIENT_ID: "id" })).rejects.toThrow();
    const env = await loadEnv({
      GOOGLE_CLIENT_ID: "id",
      GOOGLE_CLIENT_SECRET: "secret",
    });
    expect(env.GOOGLE_CLIENT_ID).toBe("id");
  });

  it("rejects short secrets and non-Postgres database URLs", async () => {
    await expect(loadEnv({ BETTER_AUTH_SECRET: "short" })).rejects.toThrow();
    await expect(
      loadEnv({ DATABASE_URL: "mysql://app@localhost/app" }),
    ).rejects.toThrow();
  });

  it("validates workflow encryption keys and requires them in production", async () => {
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
    const keys = JSON.stringify([
      { id: "k1", from: "2026-01-01T00:00:00Z", key },
    ]);
    const env = await loadEnv({ WORKFLOW_POSTGRES_ENCRYPTION_KEYS: keys });
    expect(JSON.parse(env.WORKFLOW_POSTGRES_ENCRYPTION_KEYS ?? "")).toEqual(
      JSON.parse(keys),
    );
    for (const bad of [
      "not json",
      "[]",
      JSON.stringify([{ id: "k1", from: "2026-01-01", key }]),
      JSON.stringify([
        { id: "k1", from: "2026-01-01T00:00:00Z", key: "<base64 32-byte key>" },
      ]),
      JSON.stringify([{ id: "k1", from: "2026-01-01T00:00:00Z", key: "AAAA" }]),
    ]) {
      await expect(
        loadEnv({ WORKFLOW_POSTGRES_ENCRYPTION_KEYS: bad }),
      ).rejects.toThrow();
    }
    await expect(
      loadEnv({ NODE_ENV: "production", TRUST_CLOUDFLARE_PROXY: "false" }),
    ).rejects.toThrow();
    const production = await loadEnv({
      NODE_ENV: "production",
      WORKFLOW_POSTGRES_ENCRYPTION_KEYS: keys,
      TRUST_CLOUDFLARE_PROXY: "false",
    });
    expect(production.NODE_ENV).toBe("production");
  });

  it("requires an explicit TRUST_CLOUDFLARE_PROXY in production", async () => {
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
    const production = {
      NODE_ENV: "production",
      WORKFLOW_POSTGRES_ENCRYPTION_KEYS: JSON.stringify([
        { id: "k1", from: "2026-01-01T00:00:00Z", key },
      ]),
    };
    await expect(loadEnv(production)).rejects.toThrow();
    for (const value of ["true", "false"]) {
      const env = await loadEnv({
        ...production,
        TRUST_CLOUDFLARE_PROXY: value,
      });
      expect(env.TRUST_CLOUDFLARE_PROXY).toBe(value === "true");
    }
  });
});
