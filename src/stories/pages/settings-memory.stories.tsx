import { useState } from "react";
import {
  type MemoryResult,
  MemoryView,
  type MemoryViewEntry,
} from "@/components/settings/memory-view";
import { SettingsShell } from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import {
  MAX_MEMORY_ENTRIES,
  normalizeMemoryContent,
} from "@/lib/memory/limits";
import { memoryDraftProblem, memoryUsageOf } from "@/lib/memory/usage";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * Settings → Memory with a fake store in the story: adding, editing,
 * deleting (with Undo) and the switch all work (after a short pause, like
 * a round trip) and use the store's limits. The worst cases: a
 * 500-character entry with no spaces, Bengali, emoji, an unbreakable
 * address, 100 entries (full by count) and four 500-character Bengali
 * entries (full by space).
 */

function entry(index: number, content: string): MemoryViewEntry {
  return { ref: `m${String(index).padStart(5, "0")}`, content };
}

const FEW = [
  entry(0, "Works as a backend engineer, mostly in Go and Postgres."),
  entry(1, "Prefers short answers with bullet points."),
  entry(2, "Lives in Dhaka; uses metric units and 24-hour time."),
];

const UNBROKEN = `https://example.com/${"a1b2c3d4e5".repeat(48)}`;

const WORST = [
  entry(0, "Jo."),
  entry(1, UNBROKEN.slice(0, 500)),
  entry(
    2,
    "আমি ঢাকায় থাকি এবং বাংলা ও ইংরেজি দুই ভাষাতেই উত্তর পছন্দ করি; কোড উদাহরণ ইংরেজিতে, ব্যাখ্যা বাংলায় দিলে সবচেয়ে ভালো হয়।",
  ),
  entry(3, "Loves 🧋🐈‍⬛🇧🇩 and writes commit messages with emoji 🚀✨."),
  entry(
    4,
    "Colleague's address is bartholomew.fitzgerald@northwind-industries-holdings.example.com.",
  ),
  entry(
    5,
    "Aleksandra Wiśniewska-Kowalczyk is the user's manager and signs off on every production release, usually on Thursdays after the weekly planning meeting, and prefers status updates as a short numbered list.",
  ),
];

const HUNDRED = Array.from({ length: MAX_MEMORY_ENTRIES }, (_, index) =>
  entry(index, `Fact number ${index + 1}: prefers option ${index % 7}.`),
);

/** 90 of 100 entries: almost full. */
const ALMOST_FULL = HUNDRED.slice(0, 90);

/** 500 code points, none of them ASCII: 500 estimated tokens. */
const LONG_BENGALI = Array.from("আমিপ্রতিদিনসকালেহাঁটতেযাই".repeat(30))
  .slice(0, 500)
  .join("");
const FULL_SPACE = [0, 1, 2, 3].map((index) => entry(index, LONG_BENGALI));

const ok = (): Promise<MemoryResult> => later({ ok: true as const }, 500);

/** The page with a store kept in the story's state. */
function Fake({
  initial,
  enabled = true,
  failing = false,
}: {
  initial: MemoryViewEntry[];
  enabled?: boolean;
  /** Every change fails, like a rate limit. */
  failing?: boolean;
}) {
  const [entries, setEntries] = useState(initial);
  const [on, setOn] = useState(enabled);
  const usage = memoryUsageOf(entries);
  const refused = (): Promise<{ ok: false; error: string }> =>
    later(
      { ok: false, error: "Too many attempts. Try again in a few minutes." },
      500,
    );
  return (
    <AppStoryFrame>
      <SettingsShell activeHref="/settings/memory">
        <MemoryView
          enabled={on}
          entries={entries}
          onSetEnabled={async (next) => {
            if (failing) {
              return refused();
            }
            await ok();
            setOn(next);
            return { ok: true };
          }}
          onAdd={async (raw) => {
            if (failing) {
              return refused();
            }
            const content = normalizeMemoryContent(raw);
            const existing = entries.find((item) => item.content === content);
            if (existing) {
              return later({ ok: true as const, ref: existing.ref }, 500);
            }
            if (memoryDraftProblem(raw, usage)) {
              return later(
                { ok: false as const, error: "Memory is full." },
                500,
              );
            }
            await ok();
            const added = entry(Date.now() % 100000, content);
            setEntries((current) => [...current, added]);
            return { ok: true, ref: added.ref };
          }}
          onEdit={async (ref, raw) => {
            if (failing) {
              return refused();
            }
            await ok();
            setEntries((current) =>
              current.map((item) =>
                item.ref === ref
                  ? { ...item, content: normalizeMemoryContent(raw) }
                  : item,
              ),
            );
            return { ok: true };
          }}
          onDelete={async (ref) => {
            if (failing) {
              return refused();
            }
            await ok();
            setEntries((current) => current.filter((item) => item.ref !== ref));
            return { ok: true };
          }}
          onDeleteAll={async () => {
            if (failing) {
              return refused();
            }
            await ok();
            setEntries([]);
            return { ok: true };
          }}
        />
      </SettingsShell>
    </AppStoryFrame>
  );
}

export const stories: StoryFile = {
  description: "Memory settings.",
  layout: "fullscreen",
  stories: [
    { name: "A few entries", render: () => <Fake initial={FEW} /> },
    { name: "Empty", render: () => <Fake initial={[]} /> },
    { name: "Off", render: () => <Fake initial={FEW} enabled={false} /> },
    {
      name: "Empty and off",
      render: () => <Fake initial={[]} enabled={false} />,
    },
    { name: "Almost full", render: () => <Fake initial={ALMOST_FULL} /> },
    { name: "Full: entries", render: () => <Fake initial={HUNDRED} /> },
    { name: "Full: space", render: () => <Fake initial={FULL_SPACE} /> },
    { name: "Worst case", render: () => <Fake initial={WORST} /> },
    { name: "Changes fail", render: () => <Fake initial={FEW} failing /> },
  ],
};
