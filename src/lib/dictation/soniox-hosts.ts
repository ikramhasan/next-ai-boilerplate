/*
 * Soniox's regional hosts (https://docs.soniox.com/data-residency). A
 * project, and so its API key, belongs to one region; audio and transcripts
 * stay there only when the matching host is used.
 *
 * No imports: `next.config.ts` loads this file for the Content-Security-Policy.
 */

export const SONIOX_REGIONS = ["us", "eu", "jp", "in"] as const;

export type SonioxRegion = (typeof SONIOX_REGIONS)[number];

const subdomain = (name: string, region: SonioxRegion) =>
  region === "us" ? `${name}.soniox.com` : `${name}.${region}.soniox.com`;

/** The REST API, called by the server to mint temporary keys. */
export const sonioxApiOrigin = (region: SonioxRegion) =>
  `https://${subdomain("api", region)}`;

/** The real-time WebSocket origin the browser streams audio to. */
export const sonioxRealtimeOrigin = (region: SonioxRegion) =>
  `wss://${subdomain("stt-rt", region)}`;

/**
 * Every region's real-time origin, for `connect-src`: the policy is fixed at
 * build time and the region is a runtime setting.
 */
export const SONIOX_REALTIME_ORIGINS = SONIOX_REGIONS.map(sonioxRealtimeOrigin);
