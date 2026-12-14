import { AppHeader } from "@/components/app-shell/app-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ConversationSkeleton, MockBanner } from "./conversation";

/**
 * A chat page while it loads, in the final page's geometry: the header bar
 * (and the demo banner when the mock model is on), the messages, and the
 * composer.
 */
export function ChatPageSkeleton({
  mock,
  title = true,
}: {
  mock: boolean;
  title?: boolean;
}) {
  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <AppHeader title={title ? <Skeleton className="h-4 w-40" /> : null} />
      {mock ? <MockBanner /> : null}
      <ConversationSkeleton />
    </div>
  );
}
