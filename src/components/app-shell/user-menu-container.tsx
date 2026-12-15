"use client";

import type { ReactNode } from "react";
import { useSidebar } from "@/components/ui/sidebar";
import { signOut } from "@/lib/auth/actions";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { useShell } from "./shell-context";
import { UserMenu, type UserMenuUser } from "./user-menu";

/** The account menu wired to sign-out and the shell's dialogs. */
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
          await signOut();
        } finally {
          // A full load: nothing of this account stays in the router cache.
          window.location.replace(SIGN_IN_PATH);
        }
      }}
    />
  );
}
