import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { returnPathFrom } from "@/lib/auth/return-path";
import {
  authFetch,
  BASE,
  Browser,
  CAPTCHA,
  clearRateLimits,
  deleteTestUsers,
  linkFrom,
  strongPassword,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/*
 * The return path (`next`) through sign-up, the verification email, Better
 * Auth's redirect and our `/verify-email` page: someone who follows a link
 * to a signed-in page without an account lands there after creating one.
 */

const SHARE = "/share/0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11";

beforeEach(async () => {
  await clearRateLimits();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

/** `POST /api/sign-up` as the sign-up form sends it, with `next`. */
async function signUpWithNext(
  browser: Browser,
  email: string,
  next: string,
  password = strongPassword(),
) {
  const form = new FormData();
  form.set("name", "Return Path");
  form.set("email", email);
  form.set("password", password);
  form.set("captcha", CAPTCHA);
  form.set("next", next);
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  const headers = browser.headers({
    "content-type": encoded.headers.get("content-type") ?? "",
    "content-length": String(body.byteLength),
  });
  const { POST } = await import("@/app/api/sign-up/route");
  return POST(
    new Request(`${BASE}/api/sign-up`, { method: "POST", headers, body }),
  );
}

async function mailedLink(email: string, after = 0) {
  const mail = await waitForEmail(email, /Confirm your email/, { after });
  return linkFrom(mail.text, "/api/auth/verify-email");
}

/** Follow the mailed link; returns where Better Auth redirects. */
async function follow(browser: Browser, link: URL): Promise<URL> {
  expect(link.origin).toBe(BASE);
  const response = await authFetch(browser, `/verify-email${link.search}`);
  expect(response.status).toBe(302);
  const location = response.headers.get("location") ?? "";
  // Same-origin relative, as our page expects.
  expect(location.startsWith("/verify-email?")).toBe(true);
  return new URL(location, BASE);
}

async function isVerified(email: string) {
  const [row] = await db
    .select({ emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.email, email));
  return row?.emailVerified;
}

describe("return path through sign-up and verification", () => {
  it("brings the return path back after the mailed link verifies the account", async () => {
    const browser = new Browser();
    const email = uniqueEmail("next-ok");
    const response = await signUpWithNext(browser, email, SHARE);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    const link = await mailedLink(email);
    expect(link.searchParams.get("callbackURL")).toBe(
      `/verify-email?status=ok&next=${encodeURIComponent(SHARE)}`,
    );
    const landed = await follow(browser, link);
    expect(landed.pathname).toBe("/verify-email");
    expect(landed.searchParams.get("status")).toBe("ok");
    expect(landed.searchParams.get("error")).toBeNull();
    // What `/verify-email` reads and hands on to sign-in.
    expect(returnPathFrom(landed.searchParams.get("next"))).toBe(SHARE);
    expect(await isVerified(email)).toBe(true);
    expect(browser.hasSession()).toBe(false);
  });

  it("keeps a return path with its own query intact", async () => {
    const next = "/settings/security?tab=a%20b&x=1";
    const email = uniqueEmail("next-query");
    expect((await signUpWithNext(new Browser(), email, next)).status).toBe(200);
    const landed = await follow(new Browser(), await mailedLink(email));
    expect(returnPathFrom(landed.searchParams.get("next"))).toBe(next);
  });

  it.each([
    "//evil.example",
    "https://evil.example/x",
    "/\\evil.example",
    "/api/x",
    "/verify-email?status=ok",
    `/${"a".repeat(600)}`,
  ])("drops the hostile return path %j", async (next) => {
    const email = uniqueEmail("next-bad");
    const response = await signUpWithNext(new Browser(), email, next);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const link = await mailedLink(email);
    expect(link.searchParams.get("callbackURL")).toBe(
      "/verify-email?status=ok",
    );
    const landed = await follow(new Browser(), link);
    expect(landed.searchParams.get("next")).toBeNull();
    expect(await isVerified(email)).toBe(true);
  });

  it("keeps the return path in a re-sent link and an unverified sign-in", async () => {
    const email = uniqueEmail("next-resend");
    const password = strongPassword();
    // Signed up without a return path: the first link is plain.
    await signUpWithNext(new Browser(), email, "/", password);
    const first = await mailedLink(email);
    expect(first.searchParams.get("callbackURL")).toBe(
      "/verify-email?status=ok",
    );

    // Better Auth accepts `/api/x` as a relative callback; our email
    // callback validates it again and leaves it out.
    let after = Date.now();
    const apiPath = await authFetch(new Browser(), "/send-verification-email", {
      body: { email, callbackURL: "/api/x" },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(apiPath.status).toBe(200);
    const plain = await mailedLink(email, after);
    expect(plain.searchParams.get("callbackURL")).toBe(
      "/verify-email?status=ok",
    );

    // The check-your-inbox page re-sends with the return path.
    await clearRateLimits();
    after = Date.now();
    const resend = await authFetch(new Browser(), "/send-verification-email", {
      body: { email, callbackURL: SHARE },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(resend.status).toBe(200);
    const resent = await mailedLink(email, after);
    expect(resent.searchParams.get("callbackURL")).toBe(
      `/verify-email?status=ok&next=${encodeURIComponent(SHARE)}`,
    );

    // A correct password on the unconfirmed account re-sends it too.
    after = Date.now();
    await clearRateLimits();
    const signIn = await authFetch(new Browser(), "/sign-in/email", {
      body: { email, password, callbackURL: SHARE },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(signIn.status).toBe(403);
    const onSignIn = await mailedLink(email, after);
    expect(onSignIn.searchParams.get("callbackURL")).toBe(
      `/verify-email?status=ok&next=${encodeURIComponent(SHARE)}`,
    );

    const landed = await follow(new Browser(), onSignIn);
    expect(landed.searchParams.get("error")).toBeNull();
    expect(returnPathFrom(landed.searchParams.get("next"))).toBe(SHARE);
    expect(await isVerified(email)).toBe(true);
  });

  it("lands on our page with the error and the return path for a bad or expired link", async () => {
    const email = uniqueEmail("next-error");
    await signUpWithNext(new Browser(), email, SHARE);
    const link = await mailedLink(email);

    const tampered = new URL(link);
    tampered.searchParams.set(
      "token",
      `${link.searchParams.get("token")}tampered`,
    );
    const invalid = await follow(new Browser(), tampered);
    expect(invalid.pathname).toBe("/verify-email");
    expect(invalid.searchParams.get("error")).toBe("INVALID_TOKEN");
    expect(returnPathFrom(invalid.searchParams.get("next"))).toBe(SHARE);

    // Two hours on, past the link's 60 minutes.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    const expired = await follow(new Browser(), link);
    vi.useRealTimers();
    expect(expired.searchParams.get("error")).toBe("TOKEN_EXPIRED");
    expect(returnPathFrom(expired.searchParams.get("next"))).toBe(SHARE);
    expect(await isVerified(email)).toBe(false);
  });
});
