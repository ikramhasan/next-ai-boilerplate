import { UserMenu } from "@/components/app-shell/user-menu";
import type { StoryFile } from "@/components/storyboard/types";
import { SidebarProvider } from "@/components/ui/sidebar";

const USER = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  image: null,
};

const WORST_USER = {
  name: "Aleksandra Wiśniewska-Kowalczyk von Hohenzollern",
  email:
    "aleksandra.wisniewska-kowalczyk@northwind-industries-holdings.example.com",
  image: null,
};

function Frame({
  count,
  collapsed = false,
  user = USER,
}: {
  count: number;
  collapsed?: boolean;
  user?: typeof USER;
}) {
  return (
    <SidebarProvider className="min-h-0">
      <div
        className="group"
        data-collapsible={collapsed ? "icon" : ""}
        data-state={collapsed ? "collapsed" : "expanded"}
      >
        <div
          className={
            collapsed
              ? "w-12 rounded-2xl bg-sidebar p-1.5 text-sidebar-foreground"
              : "w-64 rounded-2xl bg-sidebar p-2 text-sidebar-foreground"
          }
        >
          <UserMenu
            user={user}
            sharedWithMeNew={count}
            onSignOut={() => Promise.resolve()}
            onShowArchived={() => undefined}
            onShowShortcuts={() => undefined}
          />
        </div>
      </div>
    </SidebarProvider>
  );
}

export const stories: StoryFile = {
  description:
    "The account menu at the foot of the sidebar. A dot on the avatar and a count on “Shared with me” tell about chats shared with the user that they have not opened yet. Open the menu to see the count.",
  layout: "padded",
  stories: [
    { name: "Nothing new", render: () => <Frame count={0} /> },
    { name: "New shared chats", render: () => <Frame count={3} /> },
    {
      name: "More than nine",
      description: "The count caps at “9+”.",
      render: () => <Frame count={27} />,
    },
    {
      name: "Collapsed sidebar",
      render: () => <Frame count={3} collapsed />,
    },
    {
      name: "Worst case",
      render: () => <Frame count={12} user={WORST_USER} />,
    },
  ],
};
