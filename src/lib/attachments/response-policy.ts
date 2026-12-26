/*
 * The Content-Security-Policy of every response that serves an uploaded
 * file: nothing loads, nothing runs. Set in two places that must agree:
 * the attachment response itself (`serve.ts`) and the headers rules in
 * `next.config.ts`, because a header set there replaces the one a route
 * sets. Without the rule the files would go out under the app's own
 * policy. No imports: `next.config.ts` loads this file.
 */
export const ATTACHMENT_CONTENT_SECURITY_POLICY = "default-src 'none'; sandbox";

/**
 * The same for a chat's export, which may only style itself and show what it
 * carries. Nothing in it may run as this site, even if a browser shows it.
 * Also set in both places.
 */
export const EXPORT_CONTENT_SECURITY_POLICY =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
