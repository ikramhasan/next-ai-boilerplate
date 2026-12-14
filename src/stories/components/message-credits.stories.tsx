import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import { MessageFooter } from "@/components/ui/message";
import { MessageCredits } from "@/components/ui/message-credits";

/*
 * The per-answer credit figure a user sees at the end of the action row
 * (admins get the usage popover there instead).
 */

function Row({ micros }: { micros: number }) {
  return (
    <MessageFooter className="group/message">
      <ChatMessageActions>
        <ChatMessageCopyAction value="Hello" />
        <MessageCredits micros={micros} />
      </ChatMessageActions>
    </MessageFooter>
  );
}

const CASES: [string, number][] = [
  ["Typical answer", 3_272_500],
  ["Tiny (under 0.01)", 4_200],
  ["Nothing charged", 0],
  ["Long agent run", 48_310_000],
  ["Very large", 1_234_567_000_000],
];

export const stories: StoryFile = {
  description:
    "A quiet figure in an answer's action row: what the answer used, in credits. Plain text that dims with the row; screen readers hear 'This answer used … credits'.",
  layout: "padded",
  stories: [
    { name: "Default", render: () => <Row micros={3_272_500} /> },
    {
      name: "Amounts",
      description: "Under 0.01, zero, a long run, a very large amount.",
      render: () => (
        <div className="flex flex-col gap-3">
          {CASES.map(([label, micros]) => (
            <div key={label} className="flex items-center gap-4">
              <Row micros={micros} />
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
      ),
    },
  ],
};
