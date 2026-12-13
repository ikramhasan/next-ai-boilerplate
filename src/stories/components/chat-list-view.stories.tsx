import {
  MessageCircleIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  ChatListView,
  ChatListViewAction,
  ChatListViewIcon,
  ChatListViewItem,
  ChatListViewItemContent,
  ChatListViewMeta,
  ChatListViewPreview,
  ChatListViewText,
  ChatListViewTitle,
} from "@/components/ui/chat-list-view";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { toast } from "@/components/ui/toast";

interface Thread {
  id: string;
  title: string;
  preview: string;
  meta: string;
}

const THREADS: readonly Thread[] = [
  {
    id: "launch",
    title: "Product launch planning",
    preview: "Can you help me draft a launch checklist?",
    meta: "2h ago",
  },
  {
    id: "feedback",
    title: "Customer feedback review",
    preview: "Summarize the customer feedback from last week.",
    meta: "Yesterday",
  },
  {
    id: "editing",
    title: "Copy editing help",
    preview: "Rewrite this paragraph to sound more concise.",
    meta: "Mon",
  },
];

const MORE_THREADS: readonly Thread[] = [
  ...THREADS,
  {
    id: "sql",
    title: "Slow SQL query",
    preview: "Why does this join scan the whole orders table?",
    meta: "Sun",
  },
  {
    id: "pricing",
    title: "Pricing page experiment",
    preview: "Compare conversion for the annual-first layout.",
    meta: "Dec 2",
  },
  {
    id: "onboarding",
    title:
      "Onboarding email sequence for trial users who never invited a teammate",
    preview:
      "Write five short emails that nudge trial users toward inviting their team.",
    meta: "Nov 28",
  },
];

const SIDEBAR_GROUPS: readonly { label: string; threads: readonly Thread[] }[] =
  [
    { label: "Today", threads: MORE_THREADS.slice(0, 2) },
    { label: "Previous 7 days", threads: MORE_THREADS.slice(2, 5) },
    { label: "Older", threads: MORE_THREADS.slice(5) },
  ];

function ThreadRow({
  thread,
  selected,
  onSelect,
  children,
}: {
  thread: Thread;
  selected?: boolean;
  onSelect?: () => void;
  children?: ReactNode;
}) {
  return (
    <ChatListViewItem
      textValue={`${thread.title} ${thread.preview}`}
      selected={selected}
      onClick={onSelect}
    >
      <ChatListViewItemContent>
        <ChatListViewIcon>
          <MessageCircleIcon />
        </ChatListViewIcon>
        <ChatListViewText>
          <ChatListViewTitle>{thread.title}</ChatListViewTitle>
          <ChatListViewPreview>{thread.preview}</ChatListViewPreview>
        </ChatListViewText>
        <ChatListViewMeta>{thread.meta}</ChatListViewMeta>
      </ChatListViewItemContent>
      {children}
    </ChatListViewItem>
  );
}

function open(thread: Thread) {
  toast.add({ title: "Opened thread", description: thread.title });
}

function Usage() {
  return (
    <div className="w-120 max-w-full">
      <ChatListView aria-label="Recent chats">
        {THREADS.map((thread) => (
          <ThreadRow
            key={thread.id}
            thread={thread}
            onSelect={() => open(thread)}
          />
        ))}
      </ChatListView>
    </div>
  );
}

function Compact() {
  return (
    <div className="w-70 max-w-full">
      <ChatListView aria-label="Recent chats" density="compact">
        {THREADS.map((thread) => (
          <ThreadRow
            key={thread.id}
            thread={thread}
            onSelect={() => open(thread)}
          />
        ))}
      </ChatListView>
    </div>
  );
}

function ThreadActions({ thread }: { thread: Thread }) {
  return (
    <ChatListViewAction>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-xs" tabIndex={-1} />}
          aria-label={`Actions for ${thread.title}`}
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem>
            <PinIcon />
            Pin
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </ChatListViewAction>
  );
}

function Selection() {
  const [selected, setSelected] = useState(MORE_THREADS[1]?.id);
  return (
    <div className="w-120 max-w-full">
      <ChatListView aria-label="Conversations">
        {MORE_THREADS.map((thread) => (
          <ThreadRow
            key={thread.id}
            thread={thread}
            selected={thread.id === selected}
            onSelect={() => setSelected(thread.id)}
          />
        ))}
      </ChatListView>
    </div>
  );
}

function WithActions() {
  const [selected, setSelected] = useState(THREADS[0]?.id);
  return (
    <div className="w-120 max-w-full">
      <ChatListView aria-label="Conversations">
        {THREADS.map((thread) => (
          <ThreadRow
            key={thread.id}
            thread={thread}
            selected={thread.id === selected}
            onSelect={() => setSelected(thread.id)}
          >
            <ThreadActions thread={thread} />
          </ThreadRow>
        ))}
      </ChatListView>
    </div>
  );
}

function InSidebar() {
  const [selected, setSelected] = useState(MORE_THREADS[0]?.id);
  const current = MORE_THREADS.find((thread) => thread.id === selected);
  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center justify-between gap-2 py-1">
            <span className="text-sm font-semibold">Chats</span>
            <Button variant="ghost" size="icon-sm" aria-label="New chat">
              <SquarePenIcon />
            </Button>
          </div>
        </SidebarHeader>
        <SidebarContent className="px-0">
          {SIDEBAR_GROUPS.map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel className="px-4">
                {group.label}
              </SidebarGroupLabel>
              <ChatListView aria-label={group.label} density="compact">
                {group.threads.map((thread) => (
                  <ThreadRow
                    key={thread.id}
                    thread={thread}
                    selected={thread.id === selected}
                    onSelect={() => setSelected(thread.id)}
                  >
                    <ThreadActions thread={thread} />
                  </ThreadRow>
                ))}
              </ChatListView>
            </SidebarGroup>
          ))}
        </SidebarContent>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <h1 className="truncate text-sm font-medium">{current?.title}</h1>
        </header>
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="max-w-sm text-center text-sm text-muted-foreground">
            {current?.preview}
          </p>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

export const stories: StoryFile = {
  description:
    "Thread list rows for chat sidebars and conversation pickers. Arrow keys move between rows.",
  stories: [
    {
      name: "Usage",
      description: "Icon, title, preview, and a timestamp.",
      render: Usage,
    },
    {
      name: "Compact",
      description: '`density="compact"` hides the preview and the meta.',
      render: Compact,
    },
    {
      name: "Selection",
      description: "The open thread is `selected`. Long titles truncate.",
      render: Selection,
    },
    {
      name: "With actions",
      description:
        "`ChatListViewAction` shows a menu on hover or focus; ArrowRight reaches it from the row.",
      render: WithActions,
    },
    {
      name: "In sidebar",
      description: "Compact lists grouped by date in the app sidebar.",
      layout: "fullscreen",
      render: InSidebar,
    },
  ],
};
