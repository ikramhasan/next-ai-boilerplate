import { FileCodeIcon, RotateCcwIcon, TerminalIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

const GREET = `function greet(name: string) {
  return \`Hello, \${name}!\`;
}

console.log(greet("HeroUI"));
`;

const ROUTE = `import { streamText } from "ai";
import { openai } from "@ai-sdk/openai";

export async function POST(request: Request) {
  const { messages } = await request.json();

  const result = streamText({
    model: openai("gpt-4o-mini"),
    system: "You are a concise assistant.",
    messages,
  });

  return result.toUIMessageStreamResponse();
}
`;

const TOOL_ARGS = `{
  "query": "tailwind css v4 release notes",
  "maxResults": 4
}`;

const INSTALL = "pnpm add ai @ai-sdk/openai zod";

const DIFF: readonly {
  text: string;
  variant?: "added" | "removed" | "highlighted";
}[] = [
  { text: "export function SignupForm() {" },
  { text: "  const [email, setEmail] = useState(null);", variant: "removed" },
  { text: '  const [email, setEmail] = useState("");', variant: "added" },
  { text: "  const [pending, startTransition] = useTransition();" },
  { text: "" },
  { text: "  return (" },
  { text: "    <form action={signup}>", variant: "highlighted" },
];

const STACK_TRACE = `TypeError: Cannot read properties of undefined (reading 'map')
    at MessageList (app/chat/message-list.tsx:18:22)
    at renderWithHooks (react-dom.development.js:16305:18)`;

// One highlighted line per row. Code lines are positional (line N is always
// line N and never moves), so the index is a stable key.
function HighlightedCode({
  code,
  language,
  lineNumbers,
  wrap,
}: {
  code: string;
  language: string;
  lineNumbers?: boolean;
  wrap?: boolean;
}) {
  const lines = useHighlightedCode(code, language);

  return (
    <CodeBlockContent lineNumbers={lineNumbers} wrap={wrap}>
      {lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: code lines are positional and never reorder
        <CodeBlockLine key={index}>{line}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  );
}

function DefaultStory() {
  return (
    <CodeBlock className="max-w-120">
      <CodeBlockHeader>
        <CodeBlockTitle className="uppercase">typescript</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={GREET} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <HighlightedCode code={GREET} language="typescript" />
    </CodeBlock>
  );
}

function FileStory() {
  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>
          <FileCodeIcon />
          app/api/chat/route.ts
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={ROUTE} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <HighlightedCode code={ROUTE} language="ts" lineNumbers />
    </CodeBlock>
  );
}

function DiffStory() {
  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>
          <FileCodeIcon />
          signup-form.tsx
        </CodeBlockTitle>
        <span className="text-success-soft-foreground tabular-nums">+1</span>
        <span className="-ms-1 text-danger-soft-foreground tabular-nums">
          −1
        </span>
      </CodeBlockHeader>
      <CodeBlockContent lineNumbers startLine={12}>
        {DIFF.map((line) => (
          <CodeBlockLine key={line.text + line.variant} variant={line.variant}>
            {line.text}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function FloatingActionsStory() {
  return (
    <CodeBlock className="max-w-120">
      <CodeBlockActions>
        <CodeBlockCopyButton value={INSTALL} />
      </CodeBlockActions>
      <HighlightedCode code={INSTALL} language="bash" />
    </CodeBlock>
  );
}

function SmallStory() {
  return (
    <div className="flex w-full max-w-100 flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">Arguments</p>
      <CodeBlock size="sm">
        <HighlightedCode code={TOOL_ARGS} language="json" />
      </CodeBlock>
    </div>
  );
}

function StreamingStory() {
  const [length, setLength] = useState(0);
  const [run, setRun] = useState(0);
  const done = length >= ROUTE.length;

  useEffect(() => {
    if (done) {
      return;
    }
    const interval = setInterval(() => setLength((value) => value + 3), 16);
    return () => clearInterval(interval);
  }, [done]);

  return (
    <div className="flex w-full flex-col items-start gap-3">
      <CodeBlock key={run}>
        <CodeBlockHeader>
          <CodeBlockTitle className="uppercase">typescript</CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={ROUTE} disabled={!done} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <HighlightedCode
          code={ROUTE.slice(0, length)}
          language="typescript"
          lineNumbers
        />
      </CodeBlock>
      <Button
        size="sm"
        variant="tertiary"
        onClick={() => {
          setLength(0);
          setRun((value) => value + 1);
        }}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  );
}

function WrapStory() {
  const code =
    "const prompt = `Summarize the attached quarterly report in three bullet points, highlight any revenue changes above five percent, and end with one recommended next step for the growth team.`;";
  return (
    <CodeBlock className="max-w-120">
      <CodeBlockHeader>
        <CodeBlockTitle className="uppercase">javascript</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <HighlightedCode code={code} language="js" wrap />
    </CodeBlock>
  );
}

function ErrorStory() {
  return (
    <CodeBlock variant="destructive" className="max-w-140">
      <CodeBlockHeader>
        <CodeBlockTitle>
          <TerminalIcon />
          Runtime error
        </CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent>{STACK_TRACE}</CodeBlockContent>
      <CodeBlockFooter>Exited with code 1 after 1.4s</CodeBlockFooter>
    </CodeBlock>
  );
}

export const stories: StoryFile = {
  description:
    "Syntax-highlighted code with a language label and a copy action, for AI answers and tool output.",
  stories: [
    {
      name: "Default",
      description:
        "Language label and copy button. Copying swaps the icons with a blur-and-scale crossfade.",
      render: DefaultStory,
    },
    {
      name: "File with line numbers",
      layout: "padded",
      render: FileStory,
    },
    {
      name: "Diff",
      description: "Added, removed, and highlighted lines.",
      layout: "padded",
      render: DiffStory,
    },
    {
      name: "Floating actions",
      description: "Without a header, the actions appear on hover and focus.",
      render: FloatingActionsStory,
    },
    {
      name: "Small",
      description: "The compact block used for tool arguments and results.",
      render: SmallStory,
    },
    {
      name: "Streaming",
      description:
        "Code arriving token by token; only new lines are re-tokenized.",
      layout: "padded",
      render: StreamingStory,
    },
    {
      name: "Wrap",
      render: WrapStory,
    },
    {
      name: "Destructive",
      description: "Error output with a footer.",
      render: ErrorStory,
    },
  ],
};
