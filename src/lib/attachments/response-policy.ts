/*
 * The Content-Security-Policy of every response that serves an uploaded
 * file: nothing loads, nothing runs. Set in two places that must agree:
 * the attachment response itself (`serve.ts`) and the headers rules in
 * `next.config.ts`, because a header set there replaces the one a route
 * sets. Without the rule the files would go out under the app's own
 * policy. No imports: `next.config.ts` loads this file.
 */
export const ATTACHMENT_CONTENT_SECURITY_POLICY = "default-src 'none'; sandbox";
