/*
 * Files the sandbox uploaded (`upload_local_file`): a short public link on
 * Composio's API that redirects once to its storage and expires within about
 * a day. Pure.
 */

const SANDBOX_FILE_URL =
  /^https:\/\/backend\.composio\.dev\/api\/v3\/sl\/[A-Za-z0-9_-]{1,100}$/;

/** Exactly the short link `upload_local_file` returns, nothing else. */
export function isSandboxFileUrl(url: string): boolean {
  return SANDBOX_FILE_URL.test(url);
}

/** Where a link may redirect: Composio's storage (Cloudflare R2), no more. */
export function sandboxStorageUrl(location: string | null): URL | null {
  if (!(location && URL.canParse(location))) {
    return null;
  }
  const url = new URL(location);
  return url.protocol === "https:" &&
    url.port === "" &&
    url.hostname.endsWith(".r2.cloudflarestorage.com")
    ? url
    : null;
}
