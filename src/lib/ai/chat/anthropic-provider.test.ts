import { createAnthropic } from "@ai-sdk/anthropic";
import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicProviderSettings } from "./anthropic-provider";
import { mapChatError } from "./errors";

/*
 * What the SDK actually sends with these settings, captured by a fake
 * `fetch` that answers 401: no request leaves the process.
 */
async function capture(settings: { apiKey: string; baseURL?: string }) {
  let url = "";
  let apiKey: string | null = null;
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    url = String(input);
    apiKey = new Headers(init?.headers).get("x-api-key");
    return new Response(
      JSON.stringify({
        type: "error",
        error: { type: "authentication_error", message: "invalid x-api-key" },
      }),
      { status: 401, headers: { "content-type": "application/json" } },
    );
  });
  const model = createAnthropic({ ...settings, fetch })("claude-sonnet-4-5");
  const error = await model
    .doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
    })
    .then(
      () => null,
      (rejection: unknown) => rejection,
    );
  expect(fetch).toHaveBeenCalledOnce();
  return { url, apiKey, error };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("anthropicProviderSettings", () => {
  it("ignores ANTHROPIC_BASE_URL and a shell API key", async () => {
    // What a coding agent's shell exports.
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://agent-proxy.invalid:8317");
    vi.stubEnv("ANTHROPIC_API_KEY", "shell-key");
    const settings = anthropicProviderSettings({
      ANTHROPIC_API_KEY: "app-key",
    });
    expect(settings).toEqual({
      apiKey: "app-key",
      baseURL: "https://api.anthropic.com/v1",
    });
    const sent = await capture(settings);
    expect(sent.url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent.apiKey).toBe("app-key");
  });

  it("uses APP_ANTHROPIC_BASE_URL when set", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://agent-proxy.invalid:8317");
    const settings = anthropicProviderSettings({
      ANTHROPIC_API_KEY: "app-key",
      APP_ANTHROPIC_BASE_URL: "https://gateway.example.com/v1/acct/anthropic",
    });
    const sent = await capture(settings);
    expect(sent.url).toBe(
      "https://gateway.example.com/v1/acct/anthropic/messages",
    );
    expect(sent.apiKey).toBe("app-key");
    // The provider's status, host and type survive into the run row.
    expect(mapChatError(sent.error).detail).toBe(
      "401 authentication_error from gateway.example.com",
    );
  });

  it("defaults to the SDK's own URL", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", undefined);
    const sdkDefault = await capture({ apiKey: "app-key" });
    const ours = await capture(
      anthropicProviderSettings({ ANTHROPIC_API_KEY: "app-key" }),
    );
    expect(ours.url).toBe(sdkDefault.url);
  });

  it("refuses to build a provider without the app's key", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "shell-key");
    expect(() => anthropicProviderSettings({})).toThrow(/ANTHROPIC_API_KEY/);
  });
});
