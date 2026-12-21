/*
 * The app's credit arithmetic for the seed scripts, so seeded rows are
 * charged exactly like real ones. The app's modules import with the `@/`
 * alias and without file extensions (`../ai/limits`), which plain Node
 * does not resolve: map the alias to `src/`, and add `.ts` to an
 * extensionless import made from inside `src/`.
 */
import { registerHooks } from "node:module";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(
        new URL(`${specifier.slice(2)}.ts`, SRC).href,
        context,
      );
    }
    const relative = specifier.startsWith("./") || specifier.startsWith("../");
    const fromSrc = context.parentURL?.startsWith(SRC.href) ?? false;
    if (relative && fromSrc && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      return nextResolve(
        new URL(`${specifier}.ts`, context.parentURL).href,
        context,
      );
    }
    return nextResolve(specifier, context);
  },
});

const math = await import("../src/lib/credits/math.ts");
const limits = await import("../src/lib/ai/limits.ts");

export const { chargeMicros } = math;
export const { DEFAULT_CREDIT_MARKUP_BPS, DEFAULT_SIGNUP_CREDIT_MICROS } =
  limits;
