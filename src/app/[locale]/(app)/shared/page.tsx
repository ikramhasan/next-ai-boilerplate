import { Suspense } from "react";
import { SharedListSkeleton } from "@/components/share/shared-list";
import { SharedWithMeList } from "@/components/share/shared-with-me-list";
import { requireUser } from "@/lib/auth/session";
import { listSharedWithMe } from "@/lib/sharing/viewer";

/**
 * "Shared with me": the chats other people shared with the user's verified
 * address (`listSharedWithMe`). Per request, behind <Suspense>; the frame
 * prerenders.
 */
export default function SharedWithMePage() {
  return (
    <Suspense fallback={<SharedListSkeleton />}>
      <List />
    </Suspense>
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
