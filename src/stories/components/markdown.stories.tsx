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

const LONG_READ = `Short answer: **keep Postgres and add a read replica**. Sharding solves a problem you don't have yet, and it would make every later feature harder to build.

## Why the database feels slow

Your slowest queries all read the same three tables, and most of them come from the dashboard rather than from customers. When a report runs, it holds connections for several seconds, and the requests behind it wait. That looks like a capacity problem, but it is a scheduling one: the machine is busy for short bursts and idle the rest of the time.

Moving those reports to a replica removes the queue without touching the code that writes. See the [replication guide](https://www.postgresql.org/docs/current/high-availability.html) for how lag behaves, and set \`hot_standby_feedback\` if long reports get cancelled.

### What to do first

1. **Measure before you change anything.** Turn on \`pg_stat_statements\` and let it collect a full working day, including the morning peak.
2. **Move the reports.** Point the dashboard at the replica.
   - Keep everything a customer sees on the primary.
   - Label the dashboard with the replica's lag.
3. **Look again in two weeks.** If the primary is still busy, the numbers will tell you which table to fix.

\`\`\`sql
select query, calls, mean_exec_time
from pg_stat_statements
order by total_exec_time desc
limit 10;
\`\`\`

> A replica is a copy that is slightly behind. Never read your own write from it.

### What it costs

| Option | Work | Risk | Monthly |
| --- | --- | --- | ---: |
| Read replica | Two days | Low | $180 |
| Bigger primary | One hour | Low | $420 |
| Sharding | Three months | High | $1,900 |

#### If you still outgrow it

Partition the events table by month. It is the only one that grows with time rather than with customers.
`;

const LONG_READ_BENGALI = `সংক্ষেপে: **Postgres রাখুন, একটি রিড রেপ্লিকা যোগ করুন**। শার্ডিং এমন সমস্যার সমাধান, যা আপনার এখনও নেই।

## ডাটাবেস ধীর মনে হয় কেন

সবচেয়ে ধীর কোয়েরিগুলো একই তিনটি টেবিল পড়ে, আর তার বেশির ভাগই আসে ড্যাশবোর্ড থেকে, গ্রাহকদের কাছ থেকে নয়। একটি রিপোর্ট চলার সময় কয়েক সেকেন্ড ধরে সংযোগ আটকে রাখে, আর পেছনের অনুরোধগুলো অপেক্ষা করে। দেখতে ক্ষমতার সমস্যা মনে হলেও এটি আসলে সময় ভাগ করার সমস্যা।

### আগে যা করবেন

- **বদলানোর আগে মাপুন।** \`pg_stat_statements\` চালু করে পুরো একটি কর্মদিবসের তথ্য নিন।
- **রিপোর্টগুলো সরান।** ড্যাশবোর্ড রেপ্লিকা থেকে পড়ুক, গ্রাহকেরা যা দেখেন তা মূল ডাটাবেসেই থাকুক।

> রেপ্লিকা সব সময় একটু পিছিয়ে থাকে। নিজের সদ্য লেখা তথ্য সেখান থেকে পড়বেন না।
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

const MATH = String.raw`## The quadratic formula

A quadratic \(ax^2 + bx + c = 0\) with \(a \neq 0\) has the roots

$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$

Its discriminant \(\Delta = b^2 - 4ac\) tells you how many real roots there are. Prices stay text: the course costs $40, or $35 early.

\[
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
\]

| Case | Roots |
| --- | --- |
| \(\Delta > 0\) | Two real |
| \(\Delta = 0\) | One real |
| \(\Delta < 0\) | Two complex |
`;

const FENCE = "```";

const DIAGRAM = `Here is how a chat turn flows:

${FENCE}mermaid
sequenceDiagram
  participant U as User
  participant S as Server
  participant C as Claude
  U->>S: Send message
  S->>C: Stream request
  C-->>S: Tokens
  S-->>U: Tokens (durable)
  S->>S: Save message
${FENCE}

And the states of a run:

${FENCE}mermaid
stateDiagram-v2
  [*] --> streaming
  streaming --> completed
  streaming --> stopped
  streaming --> failed
  streaming --> awaiting_input
  awaiting_input --> streaming
  completed --> [*]
${FENCE}
`;

const STREAMED_RICH = String.raw`The area of a circle is \(A = \pi r^2\), so doubling the radius gives

$$
A' = \pi (2r)^2 = 4 \pi r^2
$$

${FENCE}mermaid
flowchart LR
  r[Radius r] -->|x2| r2[Radius 2r]
  r2 --> A[Area x4]
${FENCE}
`;

const WORST = String.raw`Inline math that runs very long inside a sentence: \(\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi} \quad\text{and}\quad \sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6} \quad\text{and}\quad \prod_{p\ \text{prime}} \frac{1}{1-p^{-s}} = \zeta(s)\) and then more text.

$$
\begin{pmatrix} a_{11} & a_{12} & a_{13} & a_{14} & a_{15} & a_{16} & a_{17} & a_{18} \\ a_{21} & a_{22} & a_{23} & a_{24} & a_{25} & a_{26} & a_{27} & a_{28} \end{pmatrix} \begin{pmatrix} x_1 \\ x_2 \\ x_3 \\ x_4 \\ x_5 \\ x_6 \\ x_7 \\ x_8 \end{pmatrix} = \mathbf{b}
$$

KaTeX cannot read this one, so it stays as its source: \(\frac{1}{\notamacro}\)

Code is never math: ${"`"}\(x\)${"`"} and ${"`"}$$y$$${"`"}.

Neither are these: a citation \[1\], arr\[0\], find . \( -name a \) and [Mercury](https://en.wikipedia.org/wiki/Mercury_\(planet\)).

> A quoted block:
> \[
> e^{i\pi} + 1 = 0
> \]

বাংলায় গণিত: বৃত্তের ক্ষেত্রফল \(A = \pi r^2\)।

${FENCE}mermaid
flowchart LR
  A[A very long node label that keeps going and going] --> B[Another very long node label]
  B --> C[Third step with a long name] --> D[Fourth step with a long name] --> E[Fifth step with a long name] --> F[Done]
${FENCE}

An invalid diagram stays as code:

${FENCE}mermaid
flowchart LR
  A -->
  this is not mermaid
${FENCE}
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

function StreamingRichStory() {
  const { text, done } = useStreamedText(STREAMED_RICH);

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
      name: "Long read",
      description:
        "A long answer at the chat column's width, where a line holds about 95 characters.",
      render: () => (
        <div className="w-180 max-w-full">
          <Markdown>{LONG_READ}</Markdown>
        </div>
      ),
    },
    {
      name: "Long read, Bengali",
      render: () => (
        <div className="w-180 max-w-full">
          <Markdown>{LONG_READ_BENGALI}</Markdown>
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
    {
      name: "Math",
      description:
        "KaTeX: `$$` blocks, and LaTeX's `\\(…\\)` and `\\[…\\]` as Claude writes them. A single `$` stays text.",
      render: () => (
        <div className="w-160 max-w-full">
          <Markdown>{MATH}</Markdown>
        </div>
      ),
    },
    {
      name: "Diagrams",
      description:
        "A mermaid fence becomes a diagram (Pele loads on first use) in the page's theme. Copy, on hover, copies the source.",
      render: () => (
        <div className="w-160 max-w-full">
          <Markdown>{DIAGRAM}</Markdown>
        </div>
      ),
    },
    {
      name: "Streaming math and a diagram",
      description:
        "The diagram shows as code while its fence is open and is drawn once it closes.",
      render: StreamingRichStory,
    },
    {
      name: "Worst case",
      description:
        "Long inline math, a wide matrix, an expression KaTeX cannot read, math in code, Bengali, a wide diagram and an invalid one.",
      render: () => (
        <div className="w-160 max-w-full">
          <Markdown>{WORST}</Markdown>
        </div>
      ),
    },
  ],
};
