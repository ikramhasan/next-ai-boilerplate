import { MessageSquareOffIcon } from "lucide-react";
import Link from "next/link";
import { AppHeader } from "@/components/app-shell/app-header";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export default function ChatNotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={null} />
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <Empty size="lg">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquareOffIcon />
            </EmptyMedia>
            <EmptyTitle>
              <h1>This chat doesn't exist</h1>
            </EmptyTitle>
            <EmptyDescription>
              It may have been deleted, or the link is wrong.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link href="/" className={buttonVariants()}>
              Start a new chat
            </Link>
          </EmptyContent>
        </Empty>
      </div>
    </div>
  );
}
