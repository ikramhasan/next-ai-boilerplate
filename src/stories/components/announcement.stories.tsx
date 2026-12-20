import { useState } from "react";
import { AnnouncementBar } from "@/components/app-shell/announcement-bar";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="flex w-full max-w-3xl flex-col gap-3">{children}</div>;
}

function DismissStory() {
  const [shown, setShown] = useState(true);
  return (
    <Frame>
      {shown ? (
        <AnnouncementBar
          text="Scheduled maintenance tonight from 22:00 to 22:30 UTC."
          linkUrl="/settings"
          tone="warning"
          onDismiss={() => setShown(false)}
        />
      ) : (
        <Button variant="tertiary" size="sm" onClick={() => setShown(true)}>
          Show again
        </Button>
      )}
    </Frame>
  );
}

const LONGEST =
  "New: chats can now be exported as Word documents, PDFs and HTML. Open a chat's menu in the sidebar and choose Export to try it; your older chats work too. Feedback welcome!";

export const stories: StoryFile = {
  description:
    "The announcement an admin publishes from Admin → Settings. It sits below every page's header bar in the app until the user closes it; a link opens a path in the app or an address in a new tab. Without a close button it is the admin's preview.",
  layout: "padded",
  stories: [
    {
      name: "Info",
      render: () => (
        <Frame>
          <AnnouncementBar
            text="Memory is here: the assistant can now remember what you tell it."
            linkUrl={null}
            tone="info"
            onDismiss={() => undefined}
          />
        </Frame>
      ),
    },
    {
      name: "Warning with a link",
      render: () => <DismissStory />,
    },
    {
      name: "Outside link",
      render: () => (
        <Frame>
          <AnnouncementBar
            text="Read what changed this week."
            linkUrl="https://example.com/changelog"
            tone="info"
            onDismiss={() => undefined}
          />
        </Frame>
      ),
    },
    {
      name: "Preview",
      render: () => (
        <Frame>
          <AnnouncementBar
            text="Scheduled maintenance tonight from 22:00 to 22:30 UTC."
            linkUrl="/settings"
            tone="warning"
          />
        </Frame>
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <Frame>
          <AnnouncementBar
            text={LONGEST}
            linkUrl="https://example.com/a-very-long-path/that-keeps-going"
            tone="info"
            onDismiss={() => undefined}
          />
          <AnnouncementBar
            text="আজ রাত ২২:০০ থেকে ২২:৩০ UTC পর্যন্ত রক্ষণাবেক্ষণ। চ্যাট কিছুক্ষণ থেমে যেতে পারে। 🛠️"
            linkUrl="/settings"
            tone="warning"
            onDismiss={() => undefined}
          />
          <AnnouncementBar
            text={"x".repeat(200)}
            linkUrl={null}
            tone="warning"
            onDismiss={() => undefined}
          />
          <AnnouncementBar
            text="Hi"
            linkUrl={null}
            tone="info"
            onDismiss={() => undefined}
          />
        </Frame>
      ),
    },
  ],
};
