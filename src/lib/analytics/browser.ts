import { setLogSink } from "@/lib/log";
import type { AnalyticsConfig } from "./config";
import type { BrowserEvents } from "./events";
import { redactText } from "./redact";
import { isSignedOutPage, isTrackedPage } from "./urls";

/*
 * Analytics in the browser: the small part every page loads. The SDK
 * itself (`browser-sdk.ts`, most of the weight) is fetched once the page is
 * idle, so it never competes with the chat; until then calls wait here. In
 * a build without analytics `startAnalytics` is never called and nothing is
 * ever loaded or sent.
 *
 * A consent prompt goes in `startAnalytics`: nothing is loaded, stored or
 * sent before it.
 */

type Sdk = typeof import("./browser-sdk");

const MAX_WAITING = 50;
const IDLE_TIMEOUT_MS = 5000;

let started = false;
let sdk: Sdk | null = null;
let waiting: ((sdk: Sdk) => void)[] = [];
/** Who and where, told to the SDK whenever it arrives, first of all. */
let person: { id: string | null } | null = null;
let page = "";

/** Analytics never breaks the page it watches. */
function attempt(loaded: Sdk, call: (sdk: Sdk) => void): void {
  try {
    call(loaded);
  } catch {
    // Not reported: that would come back here.
  }
}

/** Something that happened on this page: nothing, on one not reported on. */
function whenReady(call: (sdk: Sdk) => void): void {
  if (!isTrackedPage(window.location.pathname)) {
    return;
  }
  // Before the start too: a page that fails while it hydrates says so first.
  if (sdk) {
    attempt(sdk, call);
  } else if (waiting.length < MAX_WAITING) {
    waiting.push(call);
  }
}

function applyPerson(loaded: Sdk): void {
  if (person?.id) {
    loaded.identify(person.id);
  } else if (person) {
    loaded.forget();
  }
}

/*
 * As soon as this script runs, before React hydrates the page: an error
 * from then on waits here for the SDK. Without analytics it waits for
 * nothing (`MAX_WAITING` bounds it).
 */
if (typeof window !== "undefined") {
  const uncaught = { uncaught: "yes" };
  window.addEventListener("error", (event) => {
    // A resource that failed to load has no error to report.
    if (event.error) {
      reportError(event.error, uncaught);
    }
  });
  window.addEventListener("unhandledrejection", (event) =>
    reportError(event.reason, uncaught),
  );
  // `log.error` in the browser reports the error it was given.
  setLogSink((level, message, args) => {
    const error = args.find((arg) => arg instanceof Error);
    if (level === "error" && error) {
      reportError(error, { log: redactText(message) });
    }
  });
}

async function load(config: AnalyticsConfig) {
  try {
    const loaded = await import("./browser-sdk");
    loaded.init(config);
    sdk = loaded;
    attempt(loaded, applyPerson);
    attempt(loaded, (ready) => ready.showPage(page));
    for (const call of waiting) {
      attempt(loaded, call);
    }
  } catch {
    // Offline, or blocked: the app does not need it.
    started = false;
  }
  waiting = [];
}

function startAnalytics(config: AnalyticsConfig): void {
  // An automated browser (a crawler, a test) is nobody: the SDK would load,
  // drop everything and warn about it on the console.
  if (started || navigator.webdriver) {
    return;
  }
  started = true;
  const begin = () => void load(config);
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(begin, { timeout: IDLE_TIMEOUT_MS });
  } else {
    setTimeout(begin, 1000);
  }
}

/**
 * The page changed. Nothing starts before the first tracked page, and what
 * is not one is not recorded. On a signed-out page nobody is signed in,
 * whoever this browser last knew: an expired session, a deleted account.
 */
export function showAnalyticsPage(
  config: AnalyticsConfig,
  pathname: string,
): void {
  if (isTrackedPage(pathname)) {
    startAnalytics(config);
  }
  if (isSignedOutPage(pathname)) {
    forgetAnalyticsUser();
  }
  page = pathname;
  if (sdk) {
    attempt(sdk, (loaded) => loaded.showPage(pathname));
  }
}

export function identifyAnalyticsUser(userId: string): void {
  person = { id: userId };
  if (sdk) {
    attempt(sdk, applyPerson);
  }
}

/**
 * The session on this device is over: the next visitor is someone else. An
 * anonymous visitor keeps their id, so a sign-up still joins the visit it
 * came from (the sign-in pages call this too, `ForgetDevice`).
 */
export function forgetAnalyticsUser(): void {
  person = { id: null };
  if (sdk) {
    attempt(sdk, applyPerson);
  }
}

export function trackInBrowser<Name extends keyof BrowserEvents>(
  event: Name,
  properties: BrowserEvents[Name],
): void {
  whenReady((loaded) => loaded.track(event, properties));
}

function reportError(
  error: unknown,
  properties: Record<string, string> = {},
): void {
  whenReady((loaded) => loaded.captureError(error, properties));
}
