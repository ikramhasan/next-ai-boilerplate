import "server-only";
import { env } from "@/env";
import { analyticsAppHost } from "./hosts";

/*
 * Whether this deployment sends analytics, and where. Read per call, never
 * at module load. The key and host are public, fixed when the app is built
 * (the browser and the CSP need them); the region is the host's.
 */

export interface AnalyticsConfig {
  key: string;
  host: string;
}

export function analyticsConfig(): AnalyticsConfig | null {
  const key = env.NEXT_PUBLIC_POSTHOG_KEY;
  const host = env.NEXT_PUBLIC_POSTHOG_HOST;
  return key && host ? { key, host } : null;
}

/** The API that deletes persons; null: not configured. */
export function analyticsApi(): {
  host: string;
  key: string;
  projectId: string;
} | null {
  const config = analyticsConfig();
  const key = env.POSTHOG_PERSONAL_API_KEY;
  const projectId = env.POSTHOG_PROJECT_ID;
  const host =
    env.POSTHOG_APP_HOST ?? (config ? analyticsAppHost(config.host) : null);
  return config && key && projectId && host ? { host, key, projectId } : null;
}
