import { SettingsShell } from "@/components/settings/settings-shell";
import { UsageView } from "@/components/settings/usage-view";
import type { StoryFile } from "@/components/storyboard/types";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  type CreditUsage,
  type CreditUsageSource,
  topSources,
  USAGE_DAYS,
} from "@/lib/credits/usage-types";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";

/*
 * Settings → Usage from fixtures: a typical month, no usage, one busy day,
 * and the worst case (long and Bengali titles, an untitled chat, tiny and
 * huge amounts, dictation, deleted chats and more chats than are listed).
 * Days are fixed dates so every render matches.
 */

const credits = (amount: number) =>
  Math.round(amount * MICRO_CREDITS_PER_CREDIT);

function days(amounts: (index: number) => number) {
  const first = Date.UTC(2026, 10, 17);
  return Array.from({ length: USAGE_DAYS }, (_, index) => ({
    day: new Date(first + index * 86_400_000).toISOString().slice(0, 10),
    creditMicros: credits(amounts(index)),
  }));
}

function usage(
  dayList: CreditUsage["days"],
  sources: CreditUsageSource[],
): CreditUsage {
  return {
    days: dayList,
    totalMicros: dayList.reduce((sum, day) => sum + day.creditMicros, 0),
    sources: topSources(
      [...sources].sort((a, b) => b.creditMicros - a.creditMicros),
    ),
  };
}

const chat = (
  id: number,
  title: string | null,
  amount: number,
): CreditUsageSource => ({
  kind: "chat",
  chatId: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
  title,
  creditMicros: credits(amount),
});

// A weekday rhythm with quiet weekends.
const MONTH = days((index) =>
  index % 7 === 5 || index % 7 === 6
    ? (index % 3) * 0.4
    : 2 + ((index * 7) % 11),
);

const TYPICAL = usage(MONTH, [
  chat(1, "Quarterly report: summary and charts", 48.2),
  chat(2, "Trip to Sylhet in March", 31.75),
  chat(3, "Refactor the billing module", 22.4),
  chat(4, "Cover letter draft", 9.1),
  { kind: "transcription", creditMicros: credits(8.75) },
  { kind: "dictation", creditMicros: credits(6.5) },
  chat(5, "Recipe ideas", 3.25),
  { kind: "deleted", creditMicros: credits(1.2) },
]);

const ONE_DAY = usage(
  days((index) => (index === USAGE_DAYS - 1 ? 0.37 : 0)),
  [chat(1, "Hello", 0.37)],
);

/** One huge day, a few days of a fraction of a credit, the rest empty. */
function worstDay(index: number): number {
  if (index === 3) {
    return 12_480;
  }
  return index % 4 === 0 ? 0.004 : 0;
}

const WORST = usage(days(worstDay), [
  chat(
    1,
    "An extremely long chat title that keeps going well past the width of any phone screen without a break",
    12_000,
  ),
  chat(
    2,
    "https://example.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    300,
  ),
  chat(3, "বাংলায় একটি দীর্ঘ শিরোনাম: ঢাকার আবহাওয়া ও বৃষ্টির পূর্বাভাস", 120.5),
  chat(4, null, 40),
  chat(5, "🚀✨🧋", 0.004),
  { kind: "dictation", creditMicros: credits(18) },
  { kind: "deleted", creditMicros: credits(2.5) },
  ...Array.from({ length: 14 }, (_, index) =>
    chat(10 + index, `Chat ${index + 1}`, 0.5 + index * 0.01),
  ),
]);

const EMPTY: CreditUsage = { days: days(() => 0), totalMicros: 0, sources: [] };

function Page({ usage: value }: { usage: CreditUsage }) {
  return (
    <AppStoryFrame>
      <SettingsShell activeHref="/settings/usage">
        <UsageView usage={value} />
      </SettingsShell>
    </AppStoryFrame>
  );
}

export const stories: StoryFile = {
  description: "Credits used, by day and by chat.",
  layout: "fullscreen",
  stories: [
    { name: "Typical month", render: () => <Page usage={TYPICAL} /> },
    { name: "Empty", render: () => <Page usage={EMPTY} /> },
    { name: "One day", render: () => <Page usage={ONE_DAY} /> },
    { name: "Worst case", render: () => <Page usage={WORST} /> },
  ],
};
