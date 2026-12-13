import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Markdown } from "@/components/ui/markdown";

const RESPONSE = `# Streaming chat with the AI SDK

This route uses **streamText** to send tokens to the client as soon as the model produces them.

## What you get

- Headings, lists, and [links](https://ai-sdk.dev/docs)
- Inline \`code\` snippets
- Fenced code blocks with Shiki highlighting

\`\`\`tsx
<Message>
  <MessageAvatar>AI</MessageAvatar>
  <MessageContent>
    <Markdown>{response}</Markdown>
  </MessageContent>
</Message>
\`\`\`

> Responses can include rich formatting without coupling to any SDK.
`;

const ELEMENTS = `## Choosing a model

Pick the model by **latency**, *cost*, and context size. See the [pricing page](https://example.com/pricing) for current rates.

### Comparison

| Model | Context | Input / 1M tokens |
| --- | --- | --- |
| GPT-4o mini | 128K | $0.15 |
| Claude Haiku | 200K | $0.80 |
| Gemini Flash | 1M | $0.10 |

### Steps

1. Create an API key in the dashboard
2. Add it to \`.env.local\` as \`OPENAI_API_KEY\`
3. Restart the dev server

---

- Streaming responses
  - Token-level updates
  - Tool call progress
- ~~Polling~~ is no longer needed

\`\`\`bash
pnpm add ai @ai-sdk/openai
\`\`\`

> Keys stay on the server. Never expose them in client components.
`;

const STREAM = `# Streaming demo

Each token update only re-renders changed markdown blocks.

1. First item
2. Second item
3. Third item

\`\`\`js
console.log("streaming markdown");
\`\`\`
`;

const STREAMDOWN = `# Streamdown demo

Streamdown repairs incomplete markdown while a response streams, so partially typed blocks stay readable.

- Animated words for newly streamed text
- Built-in caret while the response is active
- Graceful handling for unfinished code fences

\`\`\`tsx
<Markdown animated caret="block" isAnimating={isStreaming}>
  {response}
</Markdown>
\`\`\`
`;

// Like HeroUI's demos: 8 more characters every 120ms, once, then stop.
function useStreamedText(text: string) {
  const [length, setLength] = useState(0);
  const done = length >= text.length;

  useEffect(() => {
    if (done) {
      return;
    }
    const interval = setInterval(
      () => setLength((current) => current + 8),
      120,
    );
    return () => clearInterval(interval);
  }, [done]);

  return { text: text.slice(0, length), done };
}

function StreamingStory() {
  const { text, done } = useStreamedText(STREAM);

  return (
    <div className="w-160 max-w-full">
      <Markdown isAnimating={!done}>{text}</Markdown>
    </div>
  );
}

function WithStreamdownStory() {
  const { text, done } = useStreamedText(STREAMDOWN);

  return (
    <div className="w-160 max-w-full">
      <Markdown animated caret="block" isAnimating={!done}>
        {text}
      </Markdown>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "AI responses rendered as markdown with Streamdown. The content is split into memoized blocks, so while a response streams only the block that changed re-renders, and unterminated markdown is repaired as it arrives. Raw HTML is sanitized.",
  stories: [
    {
      name: "Default",
      render: () => (
        <div className="w-160 max-w-full">
          <Markdown>{RESPONSE}</Markdown>
        </div>
      ),
    },
    {
      name: "Streaming",
      description:
        "Tokens arrive every 120ms. Finished blocks keep their rendered tree; only the last one updates.",
      render: StreamingStory,
    },
    {
      name: "With Streamdown",
      description:
        "`animated` fades each new word in and `caret` shows a caret after the text while `isAnimating`.",
      render: WithStreamdownStory,
    },
    {
      name: "All elements",
      description:
        "Tables, ordered and nested lists, a rule, strikethrough (GFM), and links.",
      render: () => (
        <div className="w-160 max-w-full">
          <Markdown>{ELEMENTS}</Markdown>
        </div>
      ),
    },
  ],
};
