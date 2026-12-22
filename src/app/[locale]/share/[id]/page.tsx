import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SharedChatSkeleton } from "@/components/share/shared-chat-skeleton";
import { SharedChatUnavailable } from "@/components/share/shared-chat-unavailable";
import { SharedChatView } from "@/components/share/shared-chat-view";
import { redirectTo } from "@/i18n/navigation";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { withReturnPath } from "@/lib/auth/return-path";
import { getCurrentUser } from "@/lib/auth/session";
import { type ShareViewer, shareIdOf } from "@/lib/sharing/access";
import { loadSharedChat, markShareViewed } from "@/lib/sharing/viewer";

/*
 * A shared chat, read-only (`src/lib/sharing/`). Outside the app shell, and
 * a page the proxy knows (`page-routes.ts`) but never a signed-in path: a
 * public share opens signed out.
 *
 * The frame prerenders with nothing about the share; the share (the
 * session, `params`, the database) streams into a skeleton of the same
 * layout. Who sees what is `loadSharedChat`'s decision alone:
 *
 * - no access, signed out: sign in (or sign up) and come back here, for a
 *   well-formed id; a malformed one is the ordinary not-found;
 * - no access, signed in: "This chat isn't available"
 *   (`SharedChatUnavailable`), the same for a missing chat and one shared
 *   with someone else.
 *
 * The title is fixed ("Shared chat", in the page's language): the chat's
 * title never goes into metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("sharedChat"), robots: { index: false, follow: false } };
}

export default function SharedChatPage({
  params,
}: PageProps<"/[locale]/share/[id]">) {
  return (
    // Left out of session recordings, in the moment before they stop too.
    <div className="contents" data-replay="block">
      <Suspense fallback={<SharedChatSkeleton />}>
        <SharedConversation params={params} />
      </Suspense>
    </div>
  );
}

async function SharedConversation({
  params,
}: {
  params: PageProps<"/[locale]/share/[id]">["params"];
}) {
  const { id } = await params;
  const shareId = shareIdOf(id);
  if (!shareId) {
    notFound();
  }
  const user = await getCurrentUser();
  const viewer: ShareViewer = user
    ? { id: user.id, email: user.email, emailVerified: user.emailVerified }
    : null;
  const chat = await loadSharedChat(shareId, viewer);
  if (!chat) {
    if (!user) {
      redirectTo(withReturnPath(SIGN_IN_PATH, `/share/${shareId}`));
    }
    // Rendered, not `notFound()`: thrown once the page is streaming, that
    // reaches a browser that has already hydrated as a React error (#419).
    return (
      <SharedChatUnavailable
        email={user.email}
        emailVerified={user.emailVerified}
      />
    );
  }
  await markShareViewed(shareId, viewer);
  return <SharedChatView chat={chat} signedIn={user !== null} />;
}
