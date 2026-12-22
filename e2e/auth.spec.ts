import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";
import {
  menuSettled,
  resetSignInLimits,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * The main auth journey against the production build: sign up with a photo,
 * confirm through the Mailpit inbox, sign in, turn on two-factor, sign out,
 * sign in again with the second factor, then add a passkey (virtual
 * authenticator) and sign in with it. Needs the compose services and
 * `pnpm db:setup`.
 */

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const MAILPIT = "http://127.0.0.1:54333/api/v1";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

async function resetRateLimits() {
  const client = new Client({
    // biome-ignore lint/style/noProcessEnv: the test runner (not the app) reads the URL loaded from .env.local or CI.
    connectionString: process.env.DATABASE_URL,
  });
  await client.connect();
  try {
    await resetSignInLimits(client);
  } finally {
    await client.end();
  }
}

async function latestEmail(to: string, subject: RegExp) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const search = await fetch(
      `${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await search.json()) as {
      messages: { ID: string; Subject: string }[];
    };
    const match = messages.find((message) => subject.test(message.Subject));
    if (match) {
      const detail = await fetch(`${MAILPIT}/message/${match.ID}`);
      return ((await detail.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email to ${to}`);
}

function totp(secret: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/\s/g, "")) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const key = Buffer.alloc(Math.floor(bits.length / 8));
  for (let index = 0; index < key.length; index++) {
    key[index] = Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2);
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = (hmac.at(-1) ?? 0) & 0xf;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(
    6,
    "0",
  );
}

/** Wait for the start of a fresh 30 s window so a code is never reused. */
async function freshTotp(secret: string): Promise<string> {
  const intoWindow = Date.now() % 30_000;
  await new Promise((resolve) =>
    setTimeout(resolve, 30_000 - intoWindow + 200),
  );
  return totp(secret);
}

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !turnstileFrameNotLoaded(message)
    ) {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

/** Sign out from the account menu at the foot of the sidebar. */
async function signOut(page: Page) {
  await page.getByRole("button", { name: /^Account:/ }).click();
  await menuSettled(page);
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

async function waitForCaptcha(page: Page | Locator) {
  await expect(page.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
}

const email = `e2e-${Date.now()}@example.com`;
const password = `e2e ${crypto.randomUUID()} pass`;
let totpSecret = "";

test.beforeAll(resetRateLimits);

test("sign up with a photo, confirm the email and sign in", async ({
  page,
}) => {
  const problems = watchConsole(page);
  const photo = await sharp({
    create: { width: 640, height: 480, channels: 3, background: "#4f7cff" },
  })
    .png()
    .toBuffer();

  await page.goto("/sign-up");
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "me.png", mimeType: "image/png", buffer: photo });
  // The preview shows once the form holds the photo.
  await expect(page.locator('img[src^="blob:"]')).toBeVisible();
  await page.getByLabel("Name").fill("E2E Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/check-email$/);
  await expect(page.getByText(email)).toBeVisible();

  const text = await latestEmail(email, /Confirm your email/);
  const link = text.match(/https?:\/\/\S+\/api\/auth\/verify-email\S+/)?.[0];
  expect(link).toBeTruthy();
  expect(new URL(link ?? "").origin).toBe(new URL(page.url()).origin);
  await page.goto(link ?? "");
  await expect(
    page.getByRole("heading", { name: "Email confirmed" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // The signed-in home is a new chat.
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "What's on your mind, E2E?" }),
  ).toBeVisible();
  // The photo is served by the ownership-checked route.
  const avatar = page.locator('img[src^="/api/avatar"]').first();
  await expect(avatar).toBeVisible();
  const response = await page.request.get(
    (await avatar.getAttribute("src")) ?? "",
  );
  expect(response.headers()["content-type"]).toBe("image/webp");

  // Session cookie: HttpOnly, SameSite=Lax, prefixed. (Secure and
  // `__Secure-` come with an https origin; this server is http://localhost.)
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) =>
    cookie.name.endsWith("app.session_token"),
  );
  expect(session?.name).toBe("app.session_token");
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Lax");

  expect(problems).toEqual([]);
});

test("turn on two-factor, sign out, and sign in with a code", async ({
  page,
}) => {
  const problems = watchConsole(page);
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();

  await page.goto("/settings/security");
  await page.getByRole("button", { name: "Set up" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(
    dialog.getByRole("img", { name: "QR code for your authenticator app" }),
  ).toBeVisible();
  await dialog.getByText("Can't scan? Enter the key instead").click();
  totpSecret = (await dialog.locator("code").textContent()) ?? "";
  expect(totpSecret.length).toBeGreaterThan(20);
  await dialog.getByLabel("Code from the app").fill(totp(totpSecret));
  await expect(
    dialog.getByRole("heading", { name: "Two-factor authentication is on" }),
  ).toBeVisible();
  await expect(dialog.locator("li")).toHaveCount(10);
  await dialog.getByRole("button", { name: "I saved them" }).click();
  await expect(page.getByText("On", { exact: true })).toBeVisible();

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in\/two-factor/);

  // Skipping the second step leads straight back to sign-in.
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings/);

  await page.goto("/sign-in/two-factor");
  await page
    .getByLabel("Authentication code")
    .fill(await freshTotp(totpSecret));
  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();

  expect(problems).toEqual([]);
});

test("add a passkey and sign in with it", async ({ page }) => {
  const problems = watchConsole(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await resetRateLimits();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in\/two-factor/);
  await page
    .getByLabel("Authentication code")
    .fill(await freshTotp(totpSecret));
  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();

  await page.goto("/settings/security");
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(
    page.getByText("This device only").or(page.getByText("Synced")),
  ).toBeVisible();

  // The sign-in page also starts a passkey autofill request as it loads.
  // A real browser waits for the user to pick the passkey from the email
  // field's menu; the virtual authenticator answers it at once, so the page
  // would sign itself back in before the button is pressed. Here the first
  // challenge request (autofill's) never gets an answer, like a person who
  // hasn't opened the menu; the page cancels it when the button is pressed,
  // and the button's own request goes through.
  const AUTOFILL_OPTIONS = "**/api/auth/passkey/generate-authenticate-options";
  let heldAutofill = false;
  await page.route(AUTOFILL_OPTIONS, (route) => {
    if (heldAutofill) {
      return route.continue();
    }
    heldAutofill = true;
    return new Promise<void>(() => undefined);
  });
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Last used")).toBeVisible();
  await expect.poll(() => heldAutofill).toBe(true);
  await page.getByRole("button", { name: /Sign in with a passkey/ }).click();
  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });

  expect(problems).toEqual([]);
});

/**
 * The page on screen. After a client-side navigation Next keeps the previous
 * page mounted but hidden, so two forms with the same labels can exist.
 */
function shown(page: Page) {
  return page.locator("main").filter({ visible: true });
}

test("a return path survives sign-up, the emailed link and sign-in", async ({
  page,
}) => {
  const problems = watchConsole(page);
  await resetRateLimits();
  const returnEmail = `e2e-return-${Date.now()}@example.com`;
  const returnPassword = `e2e ${crypto.randomUUID()} pass`;
  const next = encodeURIComponent("/settings/security");

  await page.goto("/sign-in?next=/settings/security");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(`/sign-up?next=${next}`);
  await expect(
    shown(page).getByRole("link", { name: "Sign in", exact: true }),
  ).toHaveAttribute("href", `/sign-in?next=${next}`);

  await shown(page).getByLabel("Name").fill("Return Person");
  await shown(page).getByLabel("Email").fill(returnEmail);
  await shown(page)
    .getByLabel("Password", { exact: true })
    .fill(returnPassword);
  await waitForCaptcha(shown(page));
  await shown(page).getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(`/check-email?next=${next}`);

  const text = await latestEmail(returnEmail, /Confirm your email/);
  const link = text.match(/https?:\/\/\S+\/api\/auth\/verify-email\S+/)?.[0];
  await page.goto(link ?? "");
  await expect(
    page.getByRole("heading", { name: "Email confirmed" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`/sign-in?next=${next}`);
  await shown(page).getByLabel("Email").fill(returnEmail);
  await shown(page)
    .getByLabel("Password", { exact: true })
    .fill(returnPassword);
  await waitForCaptcha(shown(page));
  await shown(page)
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(page).toHaveURL(/\/settings\/security$/);

  expect(problems).toEqual([]);
});

test("a shared chat link explains which address to use", async ({ page }) => {
  const problems = watchConsole(page);
  const share = "/share/0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11";

  await page.goto(`/sign-in?next=${encodeURIComponent(share)}`);
  await expect(
    page.getByText("Sign in with the email address this chat was shared with."),
  ).toBeVisible();

  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(`/sign-up?next=${encodeURIComponent(share)}`);
  await expect(
    shown(page).getByText("Use the email address this chat was shared with."),
  ).toBeVisible();

  // Any other return path shows no such notice.
  await page.goto("/sign-in?next=/settings/security");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(/this chat was shared with/)).toHaveCount(0);

  expect(problems).toEqual([]);
});

test("a disposable address is refused on the form, a refused Google sign-in on arrival", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("Throwaway");
  await page.getByLabel("Email").fill("someone@mailinator.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(`e2e ${crypto.randomUUID()} pass`);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use a permanent email address.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveAttribute(
    "aria-invalid",
    "true",
  );

  // Where Better Auth sends it (`errorCallbackURL`).
  await page.goto("/sign-in?error=ACCOUNT_EXISTS");
  await expect(page.getByText(/You already have an account/)).toBeVisible();
});
