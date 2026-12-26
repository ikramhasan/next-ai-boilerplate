import { join } from "node:path";
import createMDX from "@next/mdx";
import { withPostHogConfig } from "@posthog/nextjs-config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { withWorkflow } from "workflow/next";
// Validate env vars at build time: a misconfigured deploy fails fast.
import { env } from "./src/env";
import { analyticsAppHost, analyticsOrigins } from "./src/lib/analytics/hosts";
import {
  ATTACHMENT_CONTENT_SECURITY_POLICY,
  EXPORT_CONTENT_SECURITY_POLICY,
} from "./src/lib/attachments/response-policy";
import { SONIOX_REALTIME_ORIGINS } from "./src/lib/dictation/soniox-hosts";

/*
 * Content-Security-Policy, static (no nonce). A nonce needs every page
 * rendered per request, which turns off Cache Components prerendering and
 * the static shells (see the Next.js CSP guide). So scripts are limited to
 * our own origin plus Turnstile, and inline scripts are allowed: Next.js
 * streams its RSC payload in inline <script> tags and the theme script runs
 * inline before paint. The cost: CSP does not stop an injected inline
 * script; React's escaping and never rendering untrusted HTML do. Everything
 * else is locked down (no plugins, no framing, no <base> or form hijacking).
 *
 * Two third-party connections are allowed. Analytics, in a build that has
 * it (`ANALYTICS` below). And voice dictation streams the
 * microphone from the browser straight to Soniox's real-time WebSocket
 * (`src/lib/dictation/`), so audio never passes through our server. All
 * four regional origins are listed because these headers are fixed at
 * build time while `SONIOX_REGION` is a runtime setting. Only the
 * real-time origins: the REST API (which mints keys) is called by the
 * server alone. The microphone is allowed for our own origin only
 * (`Permissions-Policy`); camera and geolocation stay off.
 */
const isDev = env.NODE_ENV === "development";
const storyboardInBuild =
  env.NODE_ENV !== "production" || env.ENABLE_STORYBOARD;
const TURNSTILE = "https://challenges.cloudflare.com";
/** Connections (src/lib/connections/): app logos and the hosted sign-in. */
const CONNECTION_LOGOS = "https://logos.composio.dev";
/** The hosted sign-in page and the host it immediately redirects to. */
const CONNECTION_SIGN_IN =
  "https://connect.composio.dev https://dashboard.composio.dev";

/**
 * Analytics (src/lib/analytics/), when this build has it: events and
 * masked recordings go there. Connections only, never scripts: every part
 * of its SDK is in our own bundle.
 */
const ANALYTICS =
  env.NEXT_PUBLIC_POSTHOG_KEY && env.NEXT_PUBLIC_POSTHOG_HOST
    ? analyticsOrigins(env.NEXT_PUBLIC_POSTHOG_HOST)
    : [];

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
    // Connection logos load straight from the provider's logo host, the
    // only one the library keeps (`logoUrlOf`). They are SVG: next/image
    // would not resize them, only proxy untrusted SVG through our origin.
    `img-src 'self' data: blob: ${CONNECTION_LOGOS}${options.storyboard ? " https:" : ""}`,
    "font-src 'self'",
    "media-src 'self' blob: data:",
    `connect-src ${["'self'", ...SONIOX_REALTIME_ORIGINS, ...ANALYTICS].join(" ")}`,
    `frame-src ${options.storyboard ? "'self' " : ""}${TURNSTILE}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    // Without JavaScript the Connect form's 303 goes to the provider's
    // hosted sign-in page, which redirects to a second host; Chromium checks
    // form-action on every redirect of a submission. (With JavaScript the
    // button navigates by script, which form-action does not cover.)
    `form-action 'self' ${CONNECTION_SIGN_IN}`,
    `frame-ancestors ${options.frameAncestors}`,
    // Headers are fixed at build time, so this follows the public URL (a
    // build argument of the image), not a runtime variable.
    ...(env.NEXT_PUBLIC_APP_URL?.startsWith("https:")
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
    value: "camera=(), microphone=(self), geolocation=()",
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

/*
 * The workflow routes under `/.well-known/workflow/` are unauthenticated by
 * design: the in-process worker calls them over loopback. Cloudflare must
 * block them at the edge (docs/deployment.md); this is the second lock. A
 * request that came through Cloudflare carries `CF-Connecting-IP` and
 * `CF-Ray` (Cloudflare sets them, a client cannot remove them), a loopback
 * delivery never does, so such a request is rewritten to a 404 before the
 * route runs. A rewrite only reads headers, never the body, which the
 * workflow routes need intact (the reason the proxy must not touch them).
 * Without Cloudflare in front nothing marks an internet request, so the
 * edge or firewall rule is what protects them there.
 */
const workflowRouteGuard = ["cf-connecting-ip", "cf-ray"].map((header) => ({
  source: "/.well-known/workflow/:path*",
  has: [{ type: "header" as const, key: header }],
  destination: "/api/internal-only",
}));

const nextConfig: NextConfig = {
  // A self-contained server for the Docker image (Dockerfile).
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  typedRoutes: true,
  poweredByHeader: false,
  // The optimizer fetches local images from inside the server, past the
  // request guard: only the build's own files, never a route.
  images: {
    localPatterns: [{ pathname: "/_next/static/media/**", search: "" }],
  },
  // Let `next dev` serve HMR and dev assets through an opentunnel.xyz tunnel
  // (dev only; production ignores this).
  allowedDevOrigins: ["**.opentunnel.xyz"],
  // The PDF export's Typst engine runs wasm on worker threads it starts
  // from its own files: load it from node_modules, not from the bundle.
  serverExternalPackages: ["@typstream/node"],
  // The PDF template, logo and fonts `src/lib/chat-export/pdf.ts` reads at
  // run time, copied into the standalone server beside the route.
  outputFileTracingIncludes: {
    "/api/chats/[chatId]/export": ["./src/lib/chat-export/typst/**/*"],
    // Articles' own text, which search reads at run time
    // (`src/lib/site/documents.ts`).
    "/.well-known/search": ["./src/content/**/*.mdx"],
  },
  turbopack: {
    // Production builds without the storyboard leave every story out
    // (src/stories/registry-disabled.ts).
    resolveAlias: storyboardInBuild
      ? {}
      : { "@/stories/registry": "./src/stories/registry-disabled.ts" },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  rewrites() {
    // Before the filesystem: the workflow routes exist, so a later
    // rewrite would never apply to them.
    return Promise.resolve({
      beforeFiles: workflowRouteGuard,
      afterFiles: [],
      fallback: [],
    });
  },
  headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Uploaded files go out under a policy that lets them load and run
      // nothing. A header set here replaces the one the route sets, so
      // the routes' own policy must be repeated for their paths.
      ...[
        "/api/attachments/:id",
        "/api/admin/users/:id/chats/:chatId/attachments/:attachmentId",
        "/api/share/:shareId/attachments/:attachmentId",
        "/api/favicon",
      ].map((source) => ({
        source,
        headers: [
          {
            key: "Content-Security-Policy",
            value: ATTACHMENT_CONTENT_SECURITY_POLICY,
          },
        ],
      })),
      {
        source: "/api/chats/:chatId/export",
        headers: [
          {
            key: "Content-Security-Policy",
            value: EXPORT_CONTENT_SECURITY_POLICY,
          },
        ],
      },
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

// Points `next-intl` at the per-request language config
// (src/i18n/request.ts).
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/*
 * Blog posts and legal pages (src/content/) are MDX, compiled at build time.
 * Plugins are named by path or package: Turbopack cannot take functions.
 */
const withMDX = createMDX({
  options: {
    remarkPlugins: ["remark-gfm"],
    rehypePlugins: [join(process.cwd(), "src/content/rehype-article.mts")],
  },
});

// Compiles "use workflow" / "use step" code (the durable chat turn in
// src/workflows/) and serves the SDK's internal routes under
// /.well-known/workflow/.
const config = withWorkflow(withNextIntl(withMDX(nextConfig)));

/*
 * With the build's upload key, source maps go to the analytics provider's
 * error tracking and are deleted from the output: they are never served. A
 * failed upload fails the build. Outermost, as the plugin requires.
 */
const analyticsHost = env.NEXT_PUBLIC_POSTHOG_HOST;
const sourceMapHost =
  env.POSTHOG_APP_HOST ?? (analyticsHost && analyticsAppHost(analyticsHost));

function withSourceMapUpload(personalApiKey: string) {
  const projectId = env.POSTHOG_PROJECT_ID;
  if (!(projectId && sourceMapHost)) {
    throw new Error(
      "POSTHOG_SOURCEMAPS_KEY needs POSTHOG_PROJECT_ID, and POSTHOG_APP_HOST when NEXT_PUBLIC_POSTHOG_HOST is not PostHog's own.",
    );
  }
  return withPostHogConfig(config, {
    personalApiKey,
    projectId,
    host: sourceMapHost,
    sourcemaps: {
      enabled: true,
      releaseName: "app",
      ...(env.APP_RELEASE ? { releaseVersion: env.APP_RELEASE } : {}),
      deleteAfterUpload: true,
      failOnError: true,
    },
  });
}

export default env.POSTHOG_SOURCEMAPS_KEY
  ? withSourceMapUpload(env.POSTHOG_SOURCEMAPS_KEY)
  : config;
