/*
 * The settings the chat model builds its Anthropic provider from.
 *
 * Both values are always passed explicitly, so the SDK never falls back to
 * the process environment: given no `baseURL` it reads `ANTHROPIC_BASE_URL`,
 * which coding agents export for their own proxy (and a shell variable
 * outranks `.env.local`), and given no key it reads `process.env` too.
 * Pure: the caller hands in `env`.
 */

/** The SDK's own default (`@ai-sdk/anthropic`'s `ANTHROPIC_API_VERSIONED_URL`). */
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1";

export function anthropicProviderSettings(env: {
  ANTHROPIC_API_KEY?: string | undefined;
  APP_ANTHROPIC_BASE_URL?: string | undefined;
}): { apiKey: string; baseURL: string } {
  if (!env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set (required unless AI_MOCK).");
  }
  return {
    apiKey: env.ANTHROPIC_API_KEY,
    baseURL: env.APP_ANTHROPIC_BASE_URL ?? ANTHROPIC_API_URL,
  };
}
