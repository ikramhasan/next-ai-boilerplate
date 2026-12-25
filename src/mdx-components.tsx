import type { MDXComponents } from "mdx/types";
import Image, { type StaticImageData } from "next/image";
import type { ComponentProps } from "react";
import {
  Callout,
  CopyCode,
  Details,
  Steps,
  TaskBox,
} from "@/components/marketing/article-parts";
import { type AppHref, Link } from "@/i18n/navigation";
import { isPublicPath } from "@/lib/site/paths";

function ArticleLink({ href = "", ...props }: ComponentProps<"a">) {
  if (!href.startsWith("/")) {
    return <a href={href} {...props} />;
  }
  const isPublic = isPublicPath(href.split(/[?#]/, 1)[0] ?? "");
  return (
    <Link
      {...props}
      href={href as AppHref}
      // The app is another document: nothing to prefetch.
      {...(isPublic ? {} : { prefetch: false })}
    />
  );
}

/**
 * An image with its caption, resized and lazy-loaded:
 * `import chart from "./chart.png"`, `<Figure src={chart} alt="…" />`.
 */
function Figure({
  src,
  alt,
  caption,
  priority = false,
}: {
  src: StaticImageData;
  alt: string;
  caption?: string;
  /** For an image at the top of the article. */
  priority?: boolean;
}) {
  return (
    <figure className="image">
      <Image
        src={src}
        alt={alt}
        sizes="(width >= 48rem) 43rem, 100vw"
        placeholder="blur"
        preload={priority}
      />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

const components = {
  a: ArticleLink,
  Callout,
  CopyCode,
  Details,
  Figure,
  input: TaskBox,
  Steps,
} satisfies MDXComponents;

/** The components every MDX file gets (Next.js reads this file by name). */
export function useMDXComponents(): MDXComponents {
  return components;
}
