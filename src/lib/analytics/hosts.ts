/*
 * The provider's hosts for one region. The region is not baked in: it is
 * the ingestion host the deployment names (`NEXT_PUBLIC_POSTHOG_HOST`).
 * No imports: `next.config.ts` loads this for the CSP.
 */

const CLOUD = /^https:\/\/(us|eu)\.i\.posthog\.com$/;

const originOf = (host: string) => new URL(host).origin;

/** What the browser connects to: ingestion, and the SDK's remote config. */
export function analyticsOrigins(host: string): string[] {
  const origin = originOf(host);
  const region = CLOUD.exec(origin)?.[1];
  return region ? [origin, `https://${region}-assets.i.posthog.com`] : [origin];
}

/** The API host (person deletion, source maps); null: must be configured. */
export function analyticsAppHost(host: string): string | null {
  const region = CLOUD.exec(originOf(host))?.[1];
  return region ? `https://${region}.posthog.com` : null;
}
