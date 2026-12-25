import { ImageResponse } from "next/og";
import { siteConfig } from "@/config/site";
import { POSTS } from "@/content/blog/posts";
import { getServerTranslator } from "@/i18n/server";

/*
 * The images social cards show, drawn at build time: `/og/site.png` and one
 * per post, `/og/<slug>.png`. Not the `opengraph-image` file convention:
 * its addresses would carry the locale, which no URL of ours does.
 */

const SITE = "site";

function titleOf(name: string): string | undefined {
  return name === SITE
    ? getServerTranslator("en", "marketing")("home.title")
    : POSTS.find(({ slug }) => slug === name)?.title;
}

export function generateStaticParams() {
  return [SITE, ...POSTS.map(({ slug }) => slug)].map((name) => ({
    image: `${name}.png`,
  }));
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/og/[image]">,
) {
  const title = titleOf((await params).image.replace(/\.png$/, ""));
  if (!title) {
    return new Response(null, { status: 404 });
  }
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 80,
        background: "#f5f5f5",
        color: "#18181b",
      }}
    >
      <div
        style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 32 }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            background: "#0485f7",
          }}
        />
        {siteConfig.name}
      </div>
      <div
        style={{
          fontSize: 84,
          lineHeight: 1.08,
          letterSpacing: "-0.04em",
          textWrap: "balance",
        }}
      >
        {title}
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}
