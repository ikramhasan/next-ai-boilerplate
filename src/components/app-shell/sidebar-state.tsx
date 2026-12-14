"use client";

/*
 * The remembered collapsed sidebar, right on the first paint.
 *
 * The preference lives in the `sidebar_state` cookie (`SidebarProvider`
 * writes it on every toggle). Reading it with `cookies()` would make the
 * whole app frame request-time: the open state sits on the provider at the
 * root of the shell, so no small Suspense boundary could hold the read, and
 * the sidebar, header and composer chrome would leave the static shell.
 * Instead the shell prerenders expanded, and this inline script, parsed
 * inside the sidebar's own element, flips that element to its collapsed
 * attributes before the browser paints it. The shell's React state reads
 * the same cookie during hydration, so it renders exactly what the script
 * left in the DOM (no hydration mismatch, no width change).
 *
 * See node_modules/next/dist/docs/app/guides/preventing-flash-before-hydration.md
 */

const SIDEBAR_COOKIE = "sidebar_state";

/** Client only. False when the user last collapsed the sidebar. */
export function sidebarCookieOpen(): boolean {
  return !document.cookie.split("; ").includes(`${SIDEBAR_COOKIE}=false`);
}

/**
 * Render inside `<Sidebar>`. On a full page load it collapses the closest
 * `[data-slot=sidebar]` when the cookie says so; on client navigations the
 * script is inert (React does not run inserted scripts, and its type is
 * `text/plain` on the client so React does not warn about it either).
 */
export function SidebarStateScript({
  collapsible,
}: {
  collapsible: "offcanvas" | "icon";
}) {
  const html = `(() => {
  const sidebar = document.currentScript?.closest('[data-slot="sidebar"]');
  if (sidebar && document.cookie.split("; ").includes(${JSON.stringify(`${SIDEBAR_COOKIE}=false`)})) {
    sidebar.setAttribute("data-state", "collapsed");
    sidebar.setAttribute("data-collapsible", ${JSON.stringify(collapsible)});
  }
})();`;
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static, first-party script with no user input.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
