import { describe, expect, it } from "vitest";
import { appCallOperation } from "./connection-prices";
import { toolChargeOf } from "./tool-prices";

describe("appCallOperation", () => {
  it.each([
    ["linkedin", "managed", "composio.app-premium"],
    ["gmail", "managed", "composio.app-popular"],
    ["GMAIL", "managed", "composio.app-popular"],
    ["googledocs", "managed", "composio.app"],
    ["hackernews", "none", "composio.app-own-key"],
    ["resend", "credentials", "composio.app-own-key"],
    ["google_maps", "credentials", "composio.app-premium"],
    ["not_in_the_catalogue", null, "composio.app"],
  ] as const)("prices %s (%s) as %s", (toolkit, authKind, operation) => {
    expect(appCallOperation(toolkit, authKind)).toBe(operation);
  });

  it("charges the listed price, with the markup", () => {
    // $0.002 a Gmail call is 0.2 credits before markup.
    expect(toolChargeOf("composio.app-popular", 1, 0)).toMatchObject({
      costNanoUsd: 2_000_000,
      creditMicros: 200_000,
    });
    expect(toolChargeOf("composio.app-popular", 1, 7500).creditMicros).toBe(
      350_000,
    );
    // $3.75 for a million tokens.
    expect(
      toolChargeOf("composio.sandbox-tokens", 1_000_000, 0).costNanoUsd,
    ).toBe(3_750_000_000);
  });
});
