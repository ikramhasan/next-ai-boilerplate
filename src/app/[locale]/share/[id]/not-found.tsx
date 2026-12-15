import { Suspense } from "react";
import { NotFoundView } from "@/components/not-found-view";
import { SharedChatUnavailable } from "@/components/share/shared-chat-unavailable";
import { getCurrentUser } from "@/lib/auth/session";

/*
 * A shared chat the signed-in viewer may not see, or that does not exist:
 * one answer for both (`SharedChatUnavailable`). Signed out, only a
 * malformed id gets here (a well-formed one sends them to sign in): the
 * ordinary not-found page.
 */
export default function SharedChatNotFound() {
  return (
    <Suspense fallback={null}>
      <Unavailable />
    </Suspense>
  );
}

async function Unavailable() {
  const user = await getCurrentUser();
  if (!user) {
    return <NotFoundView />;
  }
  return (
    <SharedChatUnavailable
      email={user.email}
      emailVerified={user.emailVerified}
    />
  );
}
