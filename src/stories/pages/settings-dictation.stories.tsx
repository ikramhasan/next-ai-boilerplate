import { useTranslations } from "next-intl";
import { DictationSection } from "@/components/settings/dictation-section";
import {
  SettingsNavItem,
  SettingsShell,
} from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import {
  STORY_MICROPHONES,
  storyMicrophoneStream,
} from "@/stories/fixtures/microphones";

/*
 * Settings → Dictation: the microphone dictation listens to, kept in this
 * browser (the same choice as the composer's menu). Synthetic devices
 * stand in for the browser's; opening the list previews the picked one on
 * the level meter.
 */

function DictationTab() {
  const t = useTranslations("settings.shell");
  return <SettingsNavItem href="/settings/dictation" label={t("dictation")} />;
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <AppStoryFrame>
      <SettingsShell
        activeHref="/settings/dictation"
        moreItems={<DictationTab />}
      >
        {children}
      </SettingsShell>
    </AppStoryFrame>
  );
}

export const stories: StoryFile = {
  description:
    "Dictation settings: which microphone dictation uses. The system default unless one is picked; saved in this browser only.",
  layout: "fullscreen",
  stories: [
    {
      name: "Microphones",
      render: () => (
        <Frame>
          <DictationSection
            devices={STORY_MICROPHONES}
            getStream={storyMicrophoneStream}
          />
        </Frame>
      ),
    },
    {
      name: "No microphone",
      description: "No input found: the list says so and offers a refresh.",
      render: () => (
        <Frame>
          <DictationSection devices={[]} getStream={storyMicrophoneStream} />
        </Frame>
      ),
    },
  ],
};
