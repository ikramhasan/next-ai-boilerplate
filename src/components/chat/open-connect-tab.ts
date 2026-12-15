/*
 * Start connecting an app from the chat, in a new tab so the chat stays
 * put. Browsers allow `window.open` only in the click itself (not after an
 * `await`), so the tab is opened blank at once and sent to the sign-in
 * page once `/api/connections/link` has minted a link (links expire in ten
 * minutes: one per click, never stored or put in the page before).
 *
 * The app sends `Cross-Origin-Opener-Policy: same-origin`. The blank tab is
 * same-origin, so this page keeps its handle and can navigate it; once the
 * tab reaches the provider (another origin) the browser puts it in its own
 * browsing context group, the handle reads as closed and the provider's
 * page has no `opener`. The opener is also cleared up front.
 *
 * When the browser blocked the tab (or the user closed it meanwhile) the
 * outcome is `blocked` with the URL, for a plain link the user can click.
 *
 * A failure is a code (`reason`); the card says it in the viewer's
 * language. The blank tab's own text comes from the caller, translated.
 */

export type ConnectAttempt =
  | { kind: "idle" }
  | { kind: "opening" }
  | { kind: "opened" }
  | { kind: "blocked"; url: string }
  | { kind: "error"; reason: ConnectFailure }
  | { kind: "not-connectable" };

/** Why starting failed: offline, the server could not mint a link, other. */
export type ConnectFailure = "network" | "unavailable" | "generic";

/** What the blank tab says while the link is minted. */
export interface BlankTabWords {
  /** The viewer's language tag, for the tab's `lang`. */
  lang: string;
  title: string;
  body: string;
}

function openBlankTab(words: BlankTabWords): Window | null {
  const tab = window.open("", "_blank");
  if (!tab) {
    return null;
  }
  try {
    tab.opener = null;
    tab.document.documentElement.lang = words.lang;
    tab.document.title = words.title;
    tab.document.body.style.font = "15px system-ui, sans-serif";
    tab.document.body.style.padding = "2rem";
    tab.document.body.textContent = words.body;
  } catch {
    // A browser that refuses: the tab still navigates.
  }
  return tab;
}

/** Only http(s) on this origin or another: never `javascript:` and the like. */
function safeUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) {
    return null;
  }
  try {
    const url = new URL(value, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/**
 * Call from the click handler itself (synchronously): it opens the tab
 * before its first `await`.
 */
export async function openConnectTab(
  toolkit: string,
  words: BlankTabWords,
): Promise<ConnectAttempt> {
  const tab = openBlankTab(words);
  const fail = (attempt: ConnectAttempt): ConnectAttempt => {
    tab?.close();
    return attempt;
  };
  let response: Response;
  try {
    response = await fetch("/api/connections/link", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ toolkit }),
    });
  } catch {
    return fail({ kind: "error", reason: "network" });
  }
  if (response.status === 401) {
    // Signed out meanwhile: a reload goes through sign-in and back here.
    tab?.close();
    window.location.reload();
    return { kind: "idle" };
  }
  if (response.status === 409) {
    return fail({ kind: "not-connectable" });
  }
  const body = (await response.json().catch(() => null)) as {
    url?: unknown;
  } | null;
  const url = response.ok ? safeUrl(body?.url) : null;
  if (!url) {
    return fail({ kind: "error", reason: "unavailable" });
  }
  if (tab && !tab.closed) {
    tab.location.replace(url);
    return { kind: "opened" };
  }
  return { kind: "blocked", url };
}
