import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  SharedWithMeList,
  SharedWithMeSkeleton,
} from "@/components/share/shared-with-me-list";
import { SharedWithMePageFrame } from "@/components/share/shared-with-me-page";
import { requireUser } from "@/lib/auth/session";
import { listSharedWithMe } from "@/lib/sharing/viewer";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("sharedWithMe") };
}

/**
 * "Shared with me": the chats other people shared with the user's verified
 * address (`listSharedWithMe`). Per request, behind <Suspense>; the frame
 * prerenders.
 */
export default function SharedWithMePage() {
  return (
    <SharedWithMePageFrame>
      <Suspense fallback={<SharedWithMeSkeleton />}>
        <List />
      </Suspense>
    </SharedWithMePageFrame>
  );
}

async function List() {
  const user = await requireUser("/shared");
  const items = await listSharedWithMe({
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
  });
  return <SharedWithMeList items={items} />;
}
