import { RotateCcwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Composer, type QueuedPrompt } from "@/components/chat/composer";
import type { DraftAttachment } from "@/components/chat/use-draft-attachments";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import type { PromptInputStatus } from "@/components/ui/prompt-input";
import type { Effort, ModelId } from "@/lib/ai/models";
import {
  DOCUMENT_TYPES,
  type DocumentFormat,
  documentFormatOfName,
} from "@/lib/attachments/file-types";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";

const ATTACHMENTS: DraftAttachment[] = [
  {
    localId: "a",
    name: "Q3 board report.pdf",
    size: 2_413_002,
    mediaType: "application/pdf",
    previewUrl: null,
    state: "done",
    progress: 1,
  },
  {
    localId: "b",
    name: "revenue-by-plan-final-v2.png",
    size: 812_000,
    mediaType: "image/png",
    previewUrl: null,
    state: "uploading",
    progress: 0.42,
  },
  {
    localId: "c",
    name: "scan.pdf",
    size: 3_100_000,
    mediaType: "application/pdf",
    previewUrl: null,
    state: "error",
    progress: 0,
    error: "Password-protected PDFs can't be read.",
  },
  {
    localId: "d",
    name: "notes.doc",
    size: 12_000,
    mediaType: "application/msword",
    previewUrl: null,
    state: "error",
    progress: 0,
    error: "Old .doc files can't be read. Save it as .docx first.",
    rejected: true,
  },
];

// A composer card's state, shaped like the hook's. `size` is the picked
// file's; `read` the server's (what the model reads).
function draft(
  name: string,
  format: DocumentFormat | "pdf",
  size: number,
  patch: Partial<DraftAttachment> & {
    pages?: number | null;
    truncated?: boolean;
    read?: number;
  } = {},
): DraftAttachment {
  const { pages = null, truncated = false, read = size, ...rest } = patch;
  const mediaType =
    format === "pdf" ? "application/pdf" : DOCUMENT_TYPES[format].mediaType;
  const id = `fixture-${encodeURIComponent(name)}`;
  return {
    localId: id,
    name,
    size,
    mediaType,
    previewUrl: null,
    state: "done",
    progress: 1,
    uploaded: {
      id,
      url: `/api/attachments/${id}`,
      thumbnailUrl: null,
      mediaType,
      size: read,
      width: null,
      height: null,
      filename: name,
      animated: false,
      pages,
      truncated,
    },
    ...rest,
  };
}

const DOCUMENTS: DraftAttachment[] = [
  draft("Board brief.docx", "docx", 2_413_002, { pages: 12, read: 840_000 }),
  draft("Q3 review.pptx", "pptx", 14_200_000, { pages: 38, read: 3_100_000 }),
  draft("forecast.xlsx", "xlsx", 1_902_331),
  draft("pipeline.csv", "csv", 84_210),
  draft("export.tsv", "tsv", 12_400),
  draft("README.md", "md", 3_204),
  draft("meeting notes.txt", "txt", 918),
  draft("orders.json", "json", 48_100),
  draft("landing.html", "html", 22_700),
  draft("feed.xml", "xml", 9_300),
  draft("ci.yaml", "yaml", 2_150),
  draft("Contract v3.pdf", "pdf", 412_000, { pages: 1 }),
];

const WAITING: DraftAttachment[] = [
  draft("Board brief.docx", "docx", 2_413_002, {
    state: "processing",
    uploaded: undefined,
  }),
  draft("Q3 review.pptx", "pptx", 14_200_000, {
    state: "processing",
    uploaded: undefined,
  }),
  draft("forecast.xlsx", "xlsx", 1_902_331, {
    state: "processing",
    uploaded: undefined,
  }),
  draft("All hands 2026.pptx", "pptx", 19_800_000, {
    state: "uploading",
    progress: 0.64,
    uploaded: undefined,
  }),
];

const recording = (
  name: string,
  mediaType: string,
  size: number,
  patch: Partial<DraftAttachment> = {},
): DraftAttachment => ({
  ...draft(name, "pdf", size),
  mediaType,
  recordingId: name,
  ...patch,
});

const RECORDINGS: DraftAttachment[] = [
  recording("Interview with Nadia.m4a", "audio/mp4", 24_100_000, {
    uploaded: {
      ...(draft("x", "pdf", 1).uploaded as NonNullable<
        DraftAttachment["uploaded"]
      >),
      mediaType: "audio/mp4",
    },
  }),
  recording("Weekly sync.mp4", "video/mp4", 312_000_000, {
    state: "processing",
    uploaded: undefined,
  }),
  recording("Site visit.mov", "video/quicktime", 486_000_000, {
    state: "uploading",
    progress: 0.38,
    recordingId: undefined,
    uploaded: undefined,
  }),
  recording("rain.wav", "audio/wav", 3_900_000, {
    uploaded: {
      ...(draft("x", "pdf", 1).uploaded as NonNullable<
        DraftAttachment["uploaded"]
      >),
      mediaType: "audio/wav",
      silent: true,
    },
  }),
  recording("Voice note.ogg", "audio/ogg", 410_000, {
    state: "error",
    error: "It couldn't be transcribed. Try again.",
    uploaded: undefined,
  }),
  recording("screen capture.webm", "video/webm", 9_200_000, {
    state: "error",
    rejected: true,
    error: "No sound could be read from this file.",
    uploaded: undefined,
  }),
];

const TRUNCATED: DraftAttachment[] = [
  draft("transactions-2019-2026.csv", "csv", 18_400_000, {
    truncated: true,
    read: 409_600,
  }),
  draft("Inventory.xlsx", "xlsx", 6_100_000, { truncated: true }),
  draft("server.log.txt", "txt", 9_900_000, { truncated: true }),
];

const LONG_PASTE = "A line of a long paste.\n".repeat(400);

const LONG_PASTED = {
  id: "pasted",
  name: "Pasted text.txt",
  at: 0,
  size: LONG_PASTE.length,
  text: LONG_PASTE,
};

const PASTED: DraftAttachment[] = [
  draft("Pasted text.json", "json", LONG_PASTE.length, { paste: LONG_PASTED }),
  draft("Pasted text.txt", "txt", LONG_PASTE.length, { paste: LONG_PASTED }),
  draft("Pasted text 2.txt", "txt", LONG_PASTE.length, {
    localId: "pasted-uploading",
    state: "uploading",
    progress: 0.4,
    uploaded: undefined,
    paste: LONG_PASTED,
  }),
  draft("Pasted text 3.txt", "txt", LONG_PASTE.length, {
    localId: "pasted-failed",
    state: "error",
    progress: 0,
    uploaded: undefined,
    error: "The connection was lost. Try again.",
    paste: LONG_PASTED,
  }),
];

// A failed card: no server answer, and the browser's type (none for an old
// or unknown format).
function failed(name: string, error: string, rejected = false) {
  const format = documentFormatOfName(name);
  return draft(name, format ?? "pdf", 1_200_000, {
    mediaType: format ? DOCUMENT_TYPES[format].mediaType : "",
    state: "error",
    progress: 0,
    error,
    rejected,
    uploaded: undefined,
  });
}

const ERRORS: DraftAttachment[] = [
  failed("Salaries 2026.xlsx", "Password-protected files can't be read."),
  failed("Annual report.pptx", "More than 100 pages."),
  failed("broken.docx", "The file couldn't be opened. Try saving it as a PDF."),
  failed(
    "Huge deck.pptx",
    "The file took too long to open. Try saving it as a PDF.",
  ),
  failed(
    "Minutes.docx",
    "Too many files are being opened. Try again in a moment.",
  ),
  failed(
    "Roadmap.pptx",
    "Files can't be opened right now. Try again in a moment.",
  ),
  failed(
    "budget.xls",
    "Old .xls files can't be read. Save it as .xlsx first.",
    true,
  ),
  failed(
    "renamed.docx",
    "Only images, PDFs, Word, PowerPoint, Excel, CSV and text files.",
  ),
];

const WORST_CASE: DraftAttachment[] = [
  draft(
    "Quarterly_business_review_FINAL_v12_approved_by_Aleksandra_Wiśniewska-Kowalczyk.pptx",
    "pptx",
    20_971_520,
    { pages: 100, read: 18_000_000 },
  ),
  draft("財務報告書_2026年度_第3四半期.xlsx", "xlsx", 19_999_999, {
    truncated: true,
  }),
  draft("a.md", "md", 1, { pages: null }),
  draft("Sprawozdanie roczne — wersja ostateczna.docx", "docx", 1_000, {
    pages: 1,
  }),
  draft("Q3 review.pptx", "pptx", 14_200_000, {
    state: "processing",
    uploaded: undefined,
  }),
];

// Bytes go out, the server converts, the card settles: the detail line
// changes three times and nothing around it moves.
function LifecycleStory() {
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (step >= 14) {
      return;
    }
    const timer = setTimeout(() => setStep(step + 1), step < 10 ? 120 : 900);
    return () => clearTimeout(timer);
  }, [step]);
  const deck = draft("Q3 review.pptx", "pptx", 14_200_000, { pages: 38 });
  const sheet = draft("forecast.xlsx", "xlsx", 1_902_331);
  const items: DraftAttachment[] = [deck, sheet].map((item, index) => {
    const progress = Math.min(step / 10, 1);
    if (step < 10) {
      return { ...item, state: "uploading", progress, uploaded: undefined };
    }
    // The sheet answers fast and never shows "Processing…".
    if (index === 1 || step >= 13) {
      return item;
    }
    return { ...item, state: "processing", uploaded: undefined };
  });
  return (
    <div key={run} className="flex flex-col gap-3">
      <Story
        value="What changed since last quarter?"
        attachments={items}
        live
      />
      <Button
        variant="tertiary"
        size="xs"
        className="self-end"
        onClick={() => {
          setStep(0);
          setRun(run + 1);
        }}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  );
}

const QUEUE: QueuedPrompt[] = [
  { id: "q1", text: "And now as a table, please.", files: 0 },
  {
    id: "q2",
    text: "Then summarise the whole thing in three bullet points for the board, keeping the numbers exact and calling out the churn change.",
    files: 1,
  },
];

function Story({
  status = "ready",
  value: initialValue = "",
  attachments = [],
  queue = [],
  connection = { status: "connected" },
  context,
  stopping,
  live = false,
}: {
  status?: PromptInputStatus;
  value?: string;
  attachments?: DraftAttachment[];
  queue?: QueuedPrompt[];
  connection?: ConnectionState;
  context?: { used: number; limit: number };
  stopping?: boolean;
  /** Show `attachments` as they change (an animated story). */
  live?: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const [kept, setItems] = useState(attachments);
  const items = live ? attachments : kept;
  const [queued, setQueued] = useState(queue);
  const [selection, setSelection] = useState<{
    model: ModelId;
    effort: Effort;
  }>({ model: "claude-opus-5-6", effort: "medium" });
  return (
    <div className="mx-auto w-full max-w-3xl pt-12">
      <Composer
        value={value}
        onValueChange={setValue}
        onSubmit={() => setValue("")}
        onStop={() => undefined}
        status={status}
        stopping={stopping}
        attachments={items}
        onAddFiles={() => undefined}
        onRemoveAttachment={(id) =>
          setItems((current) => current.filter((item) => item.localId !== id))
        }
        onRetryAttachment={() => undefined}
        onAttachmentToText={(id) => {
          const text =
            items.find((item) => item.localId === id)?.paste?.text ?? "";
          setItems((current) => current.filter((item) => item.localId !== id));
          setValue((current) => current + text);
        }}
        queue={queued}
        onRemoveQueued={(id) =>
          setQueued((current) => current.filter((item) => item.id !== id))
        }
        onEditQueued={() => undefined}
        model={selection.model}
        effort={selection.effort}
        onModelChange={setSelection}
        context={context}
        connection={connection}
        onReconnect={() => undefined}
        footer="AI can make mistakes. Check important information."
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The chat composer: attachments with upload states, the queue of messages typed while an answer streams, the model and effort picker, the context meter, send and stop, and the connection pill above it.",
  layout: "padded",
  stories: [
    { name: "Empty", render: () => <Story /> },
    {
      name: "Attachments",
      description: "Uploaded, uploading, failed (retry) and rejected files.",
      render: () => (
        <Story value="What do these say?" attachments={ATTACHMENTS} />
      ),
    },
    {
      name: "Documents",
      description:
        "Word, PowerPoint, Excel, CSV, TSV, Markdown, text, JSON, HTML, XML, YAML and PDF, uploaded: type, page count when there is one, and the size of the file picked.",
      render: () => <Story value="Summarise these." attachments={DOCUMENTS} />,
    },
    {
      name: "Pasted text",
      description:
        "Long pastes, attached: each can go back into the field. One whose upload failed holds the message.",
      render: () => <Story value="Summarise these." attachments={PASTED} />,
    },
    {
      name: "Converting",
      description:
        "Sent, and the server is still working: Word and PowerPoint say Converting…, the rest Processing…. Send waits; each card can be cancelled.",
      render: () => <Story value="Summarise these." attachments={WAITING} />,
    },
    {
      name: "Recordings",
      description:
        "Audio and video: transcribed, being transcribed (Send waits), uploading, without speech, failed (retry) and without sound.",
      render: () => (
        <Story value="What was decided?" attachments={RECORDINGS} />
      ),
    },
    {
      name: "Upload lifecycle",
      description:
        "A deck uploads, converts and settles; a sheet answers at once and skips the waiting state. Nothing moves.",
      render: LifecycleStory,
    },
    {
      name: "Read in part",
      description:
        "Spreadsheets and text files too long to read in full: they can still be sent (hover for the details).",
      render: () => <Story value="What stands out?" attachments={TRUNCATED} />,
    },
    {
      name: "Upload errors",
      description:
        "Password-protected, too many pages, unreadable, too slow, busy, unavailable (retry), an old Office format and an unsupported file (rejected before upload).",
      render: () => <Story attachments={ERRORS} />,
    },
    {
      name: "Attachments worst case",
      description:
        "A 100-page, 21 MB deck with a long name, a truncated Japanese sheet, a 1 B one-letter file, a one-page Polish document, and a deck converting.",
      render: () => <Story attachments={WORST_CASE} />,
    },
    {
      name: "Streaming with a queue",
      render: () => (
        <Story
          status="streaming"
          queue={QUEUE}
          context={{ used: 184_000, limit: 1_000_000 }}
        />
      ),
    },
    {
      name: "Stopping",
      render: () => <Story status="streaming" stopping />,
    },
    {
      name: "Reconnecting",
      render: () => (
        <Story
          status="streaming"
          connection={{ status: "reconnecting", attempt: 3 }}
        />
      ),
    },
    {
      name: "Offline",
      render: () => (
        <Story status="streaming" connection={{ status: "offline" }} />
      ),
    },
    {
      name: "Finished while away",
      render: () => <Story connection={{ status: "completed-away" }} />,
    },
    {
      name: "Context almost full",
      render: () => <Story context={{ used: 968_000, limit: 1_000_000 }} />,
    },
    {
      name: "Long draft",
      render: () => (
        <Story
          value={Array.from(
            { length: 30 },
            (_, line) => `Line ${line + 1} of a long pasted draft.`,
          ).join("\n")}
        />
      ),
    },
  ],
};
