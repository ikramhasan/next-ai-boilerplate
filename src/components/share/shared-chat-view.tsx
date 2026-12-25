import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { withReturnPath } from "@/lib/auth/return-path";
import type { SharedChat } from "@/lib/sharing/types";
import { ReportShare } from "./report-share";
import { SharedChatConversation } from "./shared-chat-conversation";
import { SharedChatByline } from "./shared-chat-date";
import { SharedChatFrame } from "./shared-chat-frame";

/*
 * A shared chat as its viewer sees it (`/share/<id>`): the chat's title,
 * who shared it (only for an invited viewer and the owner), when the
 * snapshot was taken, and the conversation, read-only. Presentational:
 * the page loads `chat` through `loadSharedChat` (the sanitiser), the
 * storyboard passes fixtures.
 *
 * The bar offers one action that fits the viewer: signed out, signing in
 * (which comes back here, and links to creating an account); signed in,
 * their own chats; the owner, their chat itself.
 */

function SharedChatActions({
  shareId,
  signedIn,
  ownChatId,
}: {
  shareId: string;
  signedIn: boolean;
  /** The owner's chat, for an "Open chat" link. */
  ownChatId?: string;
}) {
  const t = useTranslations("sharing.page");
  if (!signedIn) {
    const here = `/share/${shareId}`;
    return (
      <Link
        href={withReturnPath(SIGN_IN_PATH, here)}
        className={buttonVariants({ size: "sm" })}
      >
        {t("signIn")}
      </Link>
    );
  }
  if (ownChatId) {
    return (
      <Link
        href={`/chat/${ownChatId}`}
        className={buttonVariants({ size: "sm" })}
      >
        {t("openChat")}
      </Link>
    );
  }
  return (
    <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
      {t("yourChats")}
    </Link>
  );
}

function SharedChatIntro({ chat }: { chat: SharedChat }) {
  const t = useTranslations("sharing");
  return (
    <div className="flex flex-col gap-2 border-b border-separator pt-6 pb-6 sm:pt-10">
      <h1 className="text-2xl font-semibold tracking-tight text-balance wrap-anywhere text-foreground sm:text-3xl">
        {chat.title ?? t("untitled")}
      </h1>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-pretty text-muted-foreground">
          <SharedChatByline chat={chat} />
        </p>
        {chat.reportable ? <ReportShare shareId={chat.shareId} /> : null}
      </div>
    </div>
  );
}

export function SharedChatView({
  chat,
  signedIn,
}: {
  chat: SharedChat;
  signedIn: boolean;
}) {
  const t = useTranslations("sharing.page");
  return (
    <SharedChatFrame
      actions={
        <SharedChatActions
          shareId={chat.shareId}
          signedIn={signedIn}
          ownChatId={chat.access === "owner" ? chat.chatId : undefined}
        />
      }
    >
      <SharedChatIntro chat={chat} />
      <div className="pt-6">
        {chat.messages.length > 0 ? (
          <SharedChatConversation messages={chat.messages} />
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        )}
      </div>
    </SharedChatFrame>
  );
}
