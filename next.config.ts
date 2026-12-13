import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
// Validate env vars at build time: a misconfigured deploy fails fast.
import { env } from "./src/env";

/*
 * Content-Security-Policy, static (no nonce). A nonce needs every page
 * rendered per request, which turns off Cache Components prerendering and
 * the static shells (see the Next.js CSP guide). So scripts are limited to
 * our own origin plus Turnstile, and inline scripts are allowed: Next.js
 * streams its RSC payload in inline <script> tags and the theme script runs
 * inline before paint. The cost: CSP does not stop an injected inline
 * script; React's escaping and never rendering untrusted HTML do. Everything
 * else is locked down (no plugins, no framing, no <base> or form hijacking,
 * no third-party connections).
 */
const isDev = env.NODE_ENV === "development";
const TURNSTILE = "https://challenges.cloudflare.com";

function contentSecurityPolicy(options: {
  frameAncestors: string;
  /** The storyboard: sample images from other origins, framed stories. */
  storyboard?: boolean;
}): string {
  return [
    "default-src 'self'",
    // 'unsafe-eval' only in development: React uses it for error overlays.
    `script-src 'self' 'unsafe-inline' ${TURNSTILE}${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${options.storyboard ? " https:" : ""}`,
    "font-src 'self'",
    "media-src 'self' blob: data:",
    "connect-src 'self'",
    `frame-src ${options.storyboard ? "'self' " : ""}${TURNSTILE}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${options.frameAncestors}`,
    ...(env.BETTER_AUTH_URL.startsWith("https:")
      ? ["upgrade-insecure-requests"]
      : []),
  ].join("; ");
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy({ frameAncestors: "'none'" }),
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  typedRoutes: true,
  poweredByHeader: false,
  // Let `next dev` serve HMR and dev assets through an opentunnel.xyz tunnel
  // (dev only; production ignores this).
  allowedDevOrigins: ["**.opentunnel.xyz"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The storyboard frames full-page stories from the same origin.
      {
        source: "/storyboard/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy({
              frameAncestors: "'none'",
              storyboard: true,
            }),
          },
        ],
      },
      {
        source: "/storyboard/view/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy({
              frameAncestors: "'self'",
              storyboard: true,
            }),
          },
        ],
      },
    ];
  },
};

// Compiles "use workflow" / "use step" code (the durable chat turn in
// src/workflows/) and serves the SDK's internal routes under
// /.well-known/workflow/.
export default withWorkflow(nextConfig);
