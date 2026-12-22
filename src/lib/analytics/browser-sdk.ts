import posthog, {
  type CaptureResult,
} from "posthog-js/dist/module.no-external";
// These register the recorder, web vitals and the request headers that name
// the recording with the SDK. From our own bundle: the SDK itself may load no
// script (`disable_external_dependency_loading`), so the CSP allows none.
import "posthog-js/dist/posthog-recorder";
import "posthog-js/dist/tracing-headers";
import "posthog-js/dist/web-vitals";
import type { AnalyticsConfig } from "./config";
import type { BrowserEvents } from "./events";
import { maskAttribute, maskInput, maskText } from "./masking";
import { isUnnamed, redactException, WITHHOLD } from "./redact";
import { isTrackedPage, safeUrl, safeUrlProperties } from "./urls";

/*
 * The provider's browser SDK and how it is held (AGENTS.md "Analytics").
 * Loaded by `browser.ts` only.
 */

const TITLE_KEYS = ["$title", "title"];

/** Every event passes here last: the page allowed, URLs and errors cleaned. */
function clean(event: CaptureResult | null): CaptureResult | null {
  if (!event) {
    return null;
  }
  if (event.event === "$snapshot") {
    return event;
  }
  if (!isTrackedPage(window.location.pathname)) {
    return null;
  }
  const { origin } = window.location;
  // Exceptions apart: their frames name our scripts, and must stay whole.
  const { $exception_list: errors, ...rest } = event.properties;
  let properties = safeUrlProperties(rest, origin);
  for (const key of TITLE_KEYS) {
    // A chat's page is titled after the chat.
    delete properties[key];
  }
  if (errors !== undefined) {
    properties = redactException({ ...properties, $exception_list: errors });
  }
  return {
    ...event,
    properties,
    ...(event.$set ? { $set: safeUrlProperties(event.$set, origin) } : {}),
    ...(event.$set_once
      ? { $set_once: safeUrlProperties(event.$set_once, origin) }
      : {}),
  };
}

export function init(config: AnalyticsConfig): void {
  posthog.init(config.key, {
    api_host: config.host,
    defaults: "2026-08-30",
    disable_external_dependency_loading: true,
    person_profiles: "identified_only",
    // Clicks, without what they were on said in words.
    autocapture: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    capture_pageview: "history_change",
    capture_performance: { web_vitals: true, network_timing: false },
    // `browser.ts` listens itself, from before this was loaded.
    capture_exceptions: false,
    // Off here, whatever the project's settings say.
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_conversations: true,
    disable_product_tours: true,
    capture_webmcp: false,
    disable_surveys: true,
    disable_web_experiments: true,
    advanced_disable_feature_flags: true,
    // Lets the server name the recording an error or event belongs to.
    tracing_headers: [window.location.hostname],
    before_send: clean,
    // Started per page (`showPage`).
    disable_session_recording: true,
    enable_recording_console_log: false,
    session_recording: {
      // Everything goes through ours, which decide (`masking.ts`).
      maskAllInputs: true,
      maskInputFn: maskInput,
      maskTextSelector: "*",
      maskTextFn: maskText,
      maskAttributeFn: maskAttribute,
      // Said, so that the project's setting cannot star the styles too.
      maskAllElementAttributes: false,
      // Files, not text: a player could not load them, and must not.
      blockSelector:
        "input[type=file], img, picture, video, audio, canvas, iframe, object, embed, [data-replay=block]",
      recordHeaders: false,
      recordBody: false,
      recordCrossOriginIframes: false,
      maskCapturedNetworkRequestFn: (request) => ({
        ...request,
        name: request.name ? safeUrl(request.name, window.location.origin) : "",
      }),
    },
  });
}

export function showPage(pathname: string): void {
  if (isTrackedPage(pathname)) {
    posthog.startSessionRecording();
  } else {
    posthog.stopSessionRecording();
  }
}

export function identify(userId: string): void {
  if (posthog.get_distinct_id() !== userId) {
    forget();
    posthog.identify(userId);
  }
}

export function forget(): void {
  if (posthog._isIdentified()) {
    posthog.reset();
  }
}

export function track<Name extends keyof BrowserEvents>(
  event: Name,
  properties: BrowserEvents[Name],
): void {
  posthog.capture(event, properties);
}

export function captureError(
  error: unknown,
  properties: Record<string, string>,
): void {
  posthog.captureException(error, {
    ...properties,
    [WITHHOLD]: isUnnamed(error),
  });
}
