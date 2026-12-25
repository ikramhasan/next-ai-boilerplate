import { describe, expect, it } from "vitest";
import { isTrackedPage, safePath, safeUrl, safeUrlProperties } from "./urls";

const OWN = "https://app.test";
const ID = "0197e6db-9a73-7b91-9e80-4e1b7158db5c";

describe("safeUrl", () => {
  it("replaces ids by a pattern", () => {
    expect(safePath(`/chat/${ID}`)).toBe("/chat/[id]");
    expect(safeUrl(`/chat/${ID}?m=${ID}`, OWN)).toBe("/chat/[id]");
    expect(safePath("/settings/billing")).toBe("/settings/billing");
    expect(safePath("/sign-in/two-factor")).toBe("/sign-in/two-factor");
  });

  it("drops link tokens and keeps campaigns", () => {
    expect(
      safeUrl(`${OWN}/sign-up?invite=s3cret&utm_source=x&next=/chat/1`, OWN),
    ).toBe(`${OWN}/sign-up?utm_source=x`);
    expect(safeUrl(`${OWN}/reset-password?token=s3cret#t`, OWN)).toBe(
      `${OWN}/reset-password`,
    );
  });

  it("keeps only the origin of another site", () => {
    expect(safeUrl("https://mail.test/inbox/secret?q=1", OWN)).toBe(
      "https://mail.test/",
    );
    expect(safeUrl("$direct", OWN)).toBe("$direct");
    expect(safeUrl("not a url", OWN)).toBe("");
  });

  it("cleans every URL property, nested ones too", () => {
    const out = safeUrlProperties(
      {
        $current_url: `${OWN}/chat/${ID}`,
        $pathname: `/chat/${ID}`,
        $session_entry_url: `${OWN}/sign-up?invite=s3cret`,
        $set_once: { $initial_current_url: `${OWN}/sign-up?invite=s3cret` },
        plan: "pro",
      },
      OWN,
    );
    expect(JSON.stringify(out)).not.toMatch(/s3cret|0197/);
    expect(out.plan).toBe("pro");
  });
});

describe("what the SDK nests", () => {
  const RESET = `${OWN}/reset-password?token=s3cret`;

  it("is cleaned at any depth, in lists and in keys", () => {
    const out = safeUrlProperties(
      {
        $web_vitals_LCP_event: { value: 12, $current_url: RESET },
        $heatmap_data: { [RESET]: [{ x: 1 }] },
        list: [{ anything: RESET }],
      },
      OWN,
    );
    expect(JSON.stringify(out)).not.toContain("s3cret");
    expect(out.$heatmap_data).toEqual({
      [`${OWN}/reset-password`]: [{ x: 1 }],
    });
    expect(out.$web_vitals_LCP_event).toMatchObject({ value: 12 });
  });

  it("does not name a page we do not report on", () => {
    expect(safeUrl(`${OWN}/admin/users/${ID}`, OWN)).toBe(`${OWN}/[other]`);
    expect(safeUrl(`${OWN}/share/${ID}`, OWN)).toBe(`${OWN}/[other]`);
    expect(safeUrl(`${OWN}/api/chats/${ID}`, OWN)).toBe(
      `${OWN}/api/chats/[id]`,
    );
  });
});

describe("isTrackedPage", () => {
  it("is an allow-list", () => {
    for (const path of [
      "/",
      `/chat/${ID}`,
      "/settings/billing",
      "/shared/by-me",
      "/sign-up",
    ]) {
      expect(isTrackedPage(path), path).toBe(true);
    }
    for (const path of [
      "/admin",
      `/admin/users/${ID}/chats/${ID}`,
      `/share/${ID}`,
      "/storyboard",
      "/connections/callback",
      "/whatever",
    ]) {
      expect(isTrackedPage(path), path).toBe(false);
    }
  });
});
