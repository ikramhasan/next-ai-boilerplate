import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { env } from "@/env";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** The storyboard is a development tool: off in production unless opted in. */
export default function StoryboardLayout({
  children,
}: LayoutProps<"/storyboard">) {
  if (env.NODE_ENV === "production" && !env.ENABLE_STORYBOARD) {
    notFound();
  }
  return children;
}
