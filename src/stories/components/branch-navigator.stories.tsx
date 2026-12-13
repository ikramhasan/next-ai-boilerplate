import { RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { BranchNavigator } from "@/components/ui/branch-navigator";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";

const VERSIONS = [
  "Paris is the capital of France.",
  "The capital of France is Paris, which has been the seat of government since the 10th century.",
  "Paris. It has been France's capital for most of the last thousand years, apart from short spells in Tours, Bordeaux and Vichy.",
];

function UsageStory() {
  const [index, setIndex] = useState(VERSIONS.length - 1);
  const text = VERSIONS[index] ?? "";

  return (
    <Message className="max-w-xl">
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        <p>{text}</p>
        <MessageFooter>
          <ChatMessageActions>
            <BranchNavigator
              index={index}
              count={VERSIONS.length}
              onIndexChange={setIndex}
            />
            <ChatMessageCopyAction value={text} />
            <ChatMessageAction aria-label="Regenerate">
              <RefreshCwIcon />
            </ChatMessageAction>
          </ChatMessageActions>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}

function Controlled({ start, count }: { start: number; count: number }) {
  const [index, setIndex] = useState(start);
  return (
    <BranchNavigator index={index} count={count} onIndexChange={setIndex} />
  );
}

function StatesStory() {
  return (
    <div className="flex flex-col gap-3 text-xs text-muted-foreground">
      <div className="flex items-center gap-4">
        <Controlled start={0} count={3} />
        First: previous is disabled
      </div>
      <div className="flex items-center gap-4">
        <Controlled start={1} count={3} />
        Middle
      </div>
      <div className="flex items-center gap-4">
        <Controlled start={2} count={3} />
        Last: next is disabled
      </div>
      <div className="flex items-center gap-4">
        <Controlled start={0} count={1} />
        One version: renders nothing
      </div>
    </div>
  );
}

// A regenerate adds a version and jumps to it; the width never changes even
// when the count goes from 9 to 10.
function GrowingStory() {
  const [count, setCount] = useState(7);
  const [index, setIndex] = useState(6);

  useEffect(() => {
    if (count >= 12) {
      return;
    }
    const timer = setTimeout(() => {
      setCount(count + 1);
      setIndex(count);
    }, 1200);
    return () => clearTimeout(timer);
  }, [count]);

  return (
    <div className="flex items-center gap-3">
      <span className="rounded-lg outline outline-1 outline-dashed outline-border">
        <BranchNavigator index={index} count={count} onIndexChange={setIndex} />
      </span>
      <span className="text-xs text-muted-foreground">
        The dashed outline shows the width holding as the count grows.
      </span>
    </div>
  );
}

function WorstCaseStory() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <Controlled start={98} count={128} />
        <span className="text-xs text-muted-foreground">128 versions</span>
      </div>
      <div dir="rtl" className="flex items-center gap-4">
        <Controlled start={1} count={4} />
        <span className="text-xs text-muted-foreground">
          من اليمين إلى اليسار
        </span>
      </div>
      <div className="w-24 rounded-lg border border-dashed border-border">
        <Controlled start={9} count={10} />
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "“‹ 2/3 ›” for flipping between regenerated versions of a reply. The ends disable, ArrowLeft/ArrowRight (Home/End) work while focus is inside, a live region announces “Version 2 of 3”, and the width is reserved for the largest count.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "In a message footer, before the actions.",
      render: UsageStory,
    },
    {
      name: "States",
      description: "First, middle, last, and a single version.",
      render: StatesStory,
    },
    {
      name: "Growing",
      description: "New versions arrive; the control keeps its width.",
      render: GrowingStory,
    },
    {
      name: "Worst case",
      description: "Three-digit counts, right-to-left, and a narrow box.",
      render: WorstCaseStory,
    },
  ],
};
