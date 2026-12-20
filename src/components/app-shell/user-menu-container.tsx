"use client";

import type { ReactNode } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { useSidebar } from "@/components/ui/sidebar";
import { signOut } from "@/lib/auth/actions";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { useShell } from "./shell-context";
import { UserMenu, type UserMenuUser } from "./user-menu";

/**
 * The account menu wired to sign-out (which first removes everything this
 * account left on the device) and the shell's dialogs.
 */
export function UserMenuContainer({
  user,
  items,
  adminItems,
  sharedWithMeNew,
}: {
  user: UserMenuUser;
  items?: ReactNode;
  adminItems?: ReactNode;
  /** Unopened chats shared with the user, counted by the server render. */
  sharedWithMeNew: number;
}) {
  const shell = useShell();
  const { sync } = useChatApp();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <UserMenu
      user={user}
      items={items}
      adminItems={adminItems}
      onShowArchived={shell.openArchived}
      onShowShortcuts={shell.openShortcuts}
      sharedWithMeNew={sharedWithMeNew}
      onNavigate={() => {
        if (isMobile) {
          setOpenMobile(false);
        }
      }}
      onSignOut={async () => {
        try {
          // Nothing of this account stays on the device.
          await sync.wipe();
          await signOut();
        } finally {
          // A full load: nothing of this account stays in the router cache.
          window.location.replace(SIGN_IN_PATH);
        }
      }}
    />
  );
}
