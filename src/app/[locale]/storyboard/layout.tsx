import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminMessagesProvider } from "@/components/admin-messages-provider";
import { env } from "@/env";
// The public site's article styles, for its stories.
import "../../article.css";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** The storyboard is a development tool: off in production unless opted in. */
export default function StoryboardLayout({
  children,
}: LayoutProps<"/[locale]/storyboard">) {
  if (env.NODE_ENV === "production" && !env.ENABLE_STORYBOARD) {
    notFound();
  }
  // Stories render admin components too: they get every message.
  return <AdminMessagesProvider>{children}</AdminMessagesProvider>;
}
