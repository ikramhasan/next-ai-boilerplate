import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signWebhookBody, verifyWebhookSignature } from "./signature";

const SECRET = "whsec_test_secret";
const BODY = '{"id":"evt_1","eventType":"subscription.paid","object":{}}';

describe("webhook signatures", () => {
  it("is the hex HMAC-SHA256 of the raw body, as Creem computes it", () => {
    expect(signWebhookBody(BODY, SECRET)).toBe(
      createHmac("sha256", SECRET).update(BODY).digest("hex"),
    );
    expect(signWebhookBody(BODY, SECRET)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("accepts a body signed with the endpoint's secret", () => {
    expect(
      verifyWebhookSignature(BODY, signWebhookBody(BODY, SECRET), SECRET),
    ).toBe(true);
    // Hex is hex in either case.
    expect(
      verifyWebhookSignature(
        BODY,
        signWebhookBody(BODY, SECRET).toUpperCase(),
        SECRET,
      ),
    ).toBe(true);
  });

  it("refuses a body that changed by one byte", () => {
    const signature = signWebhookBody(BODY, SECRET);
    expect(verifyWebhookSignature(`${BODY} `, signature, SECRET)).toBe(false);
    expect(
      verifyWebhookSignature(BODY.replace("paid", "void"), signature, SECRET),
    ).toBe(false);
    // The same JSON, formatted differently, is a different body.
    expect(
      verifyWebhookSignature(
        JSON.stringify(JSON.parse(BODY), null, 2),
        signature,
        SECRET,
      ),
    ).toBe(false);
  });

  it("refuses another secret's signature", () => {
    expect(
      verifyWebhookSignature(
        BODY,
        signWebhookBody(BODY, "whsec_other"),
        SECRET,
      ),
    ).toBe(false);
  });

  it("refuses a missing or malformed header without throwing", () => {
    const good = signWebhookBody(BODY, SECRET);
    for (const header of [
      null,
      "",
      "sha256=abc",
      good.slice(0, 63),
      `${good}00`,
      `${good.slice(0, 63)}z`,
      `sha256=${good}`,
      "x".repeat(64),
    ]) {
      expect(verifyWebhookSignature(BODY, header, SECRET)).toBe(false);
    }
  });

  it("signs non-ASCII bodies by their UTF-8 bytes", () => {
    const body = '{"name":"নাম — Zoë"}';
    expect(
      verifyWebhookSignature(body, signWebhookBody(body, SECRET), SECRET),
    ).toBe(true);
    expect(signWebhookBody(body, SECRET)).toBe(
      createHmac("sha256", SECRET)
        .update(Buffer.from(body, "utf8"))
        .digest("hex"),
    );
  });
});
