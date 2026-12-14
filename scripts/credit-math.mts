/*
 * The app's credit arithmetic for the seed scripts, so seeded rows are
 * charged exactly like real ones. `src/lib/credits/math.ts` imports with
 * the `@/` alias, which plain Node does not know: map it to `src/` first.
 */
import { registerHooks } from "node:module";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier.startsWith("@/")
        ? new URL(`${specifier.slice(2)}.ts`, SRC).href
        : specifier,
      context,
    );
  },
});

const math = await import("../src/lib/credits/math.ts");
const limits = await import("../src/lib/ai/limits.ts");

export const { chargeMicros } = math;
export const { DEFAULT_CREDIT_MARKUP_BPS, DEFAULT_SIGNUP_CREDIT_MICROS } =
  limits;
