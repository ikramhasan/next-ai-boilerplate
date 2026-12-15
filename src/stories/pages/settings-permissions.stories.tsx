import { PermissionsSection } from "@/components/settings/permissions-section";
import { SettingsShell } from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * Settings → Permissions: whether the assistant asks before acting, saved
 * the moment it changes (optimistic), for every chat. "Save fails" puts
 * the choice back and shows the error toast.
 */

const save = () => later({ ok: true as const });
const fail = () =>
  later({
    ok: false as const,
    error: "Too many attempts. Try again in a few minutes.",
  });

const ASK = { mode: "ask" } as const;
const BYPASS = { mode: "bypass" } as const;

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <AppStoryFrame>
      <SettingsShell activeHref="/settings/permissions">
        {children}
      </SettingsShell>
    </AppStoryFrame>
  );
}

export const stories: StoryFile = {
  description:
    "Permissions settings: ask before acting (default) or act without asking, for all chats.",
  layout: "fullscreen",
  stories: [
    {
      name: "Ask before acting",
      render: () => (
        <Frame>
          <PermissionsSection initial={ASK} onSave={save} />
        </Frame>
      ),
    },
    {
      name: "Act without asking",
      render: () => (
        <Frame>
          <PermissionsSection initial={BYPASS} onSave={save} />
        </Frame>
      ),
    },
    {
      name: "Save fails",
      render: () => (
        <Frame>
          <PermissionsSection initial={ASK} onSave={fail} />
        </Frame>
      ),
    },
  ],
};
