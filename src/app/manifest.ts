import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";

/*
 * Makes the app installable (its own window, no browser chrome). An
 * installed app is also exempt from Safari's seven-day deletion of a
 * site's storage, so its local replica (`src/lib/sync/`) stays. There is
 * no service worker: an open window works offline, starting one does not
 * (docs/architecture.md, "Local replica").
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: siteConfig.name,
    short_name: siteConfig.name,
    description: siteConfig.description,
    start_url: "/",
    display: "standalone",
    // The light theme's page colour (`viewport.themeColor` in the layout).
    background_color: "#f5f5f5",
    theme_color: "#f5f5f5",
    icons: [
      { src: "/icon1.png", sizes: "192x192", type: "image/png" },
      { src: "/icon2.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
