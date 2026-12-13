import {
  DownloadIcon,
  FileArchiveIcon,
  FileCodeIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  ImageIcon,
  PlusIcon,
  RotateCwIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

// A small inline picture, so the stories work offline.
const PHOTO = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c58f"/><stop offset="0.6" stop-color="#ef8a6a"/><stop offset="1" stop-color="#7b5ea7"/></linearGradient></defs><rect width="120" height="120" fill="url(#s)"/><circle cx="84" cy="44" r="14" fill="#fff4d6"/><path d="M0 92 L34 62 L58 82 L80 66 L120 96 L120 120 L0 120Z" fill="#3d3a5c"/></svg>`,
)}`;

const FILES = [
  {
    name: "project-brief.pdf",
    detail: "PDF document · 805 KB",
    tone: "danger",
    icon: FileTextIcon,
  },
  {
    name: "design-assets.zip",
    detail: "Archive · 14.5 MB",
    tone: "warning",
    icon: FileArchiveIcon,
  },
  {
    name: "quarterly-report.xlsx",
    detail: "Spreadsheet · 96 KB",
    tone: "success",
    icon: FileSpreadsheetIcon,
  },
  {
    name: "index.tsx",
    detail: "TypeScript · 4 KB",
    tone: "primary",
    icon: FileCodeIcon,
  },
  {
    name: "notes.md",
    detail: "Text document · 2 KB",
    tone: "default",
    icon: FileIcon,
  },
] as const;

function ComposerStory() {
  const [files, setFiles] = useState<readonly string[]>(
    FILES.slice(0, 3).map((file) => file.name),
  );

  return (
    <div className="flex w-full max-w-xl flex-col gap-3 rounded-3xl bg-surface p-3 shadow-surface">
      <AttachmentGroup>
        {FILES.filter((file) => files.includes(file.name)).map((file) => {
          const Icon = file.icon;
          return (
            <Attachment key={file.name}>
              <AttachmentMedia tone={file.tone}>
                <Icon />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{file.name}</AttachmentTitle>
                <AttachmentDescription>{file.detail}</AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  aria-label={`Remove ${file.name}`}
                  onClick={() =>
                    setFiles((current) =>
                      current.filter((name) => name !== file.name),
                    )
                  }
                >
                  <XIcon />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>
          );
        })}
      </AttachmentGroup>
      <p className="px-1 text-sm text-muted-foreground">
        Ask about your files…
      </p>
      <div className="flex items-center justify-between">
        <Button
          size="icon-sm"
          variant="tertiary"
          aria-label="Add a file"
          disabled={files.length === FILES.length}
          onClick={() => {
            const next = FILES.find((file) => !files.includes(file.name));
            if (next) {
              setFiles((current) => [...current, next.name]);
            }
          }}
        >
          <PlusIcon />
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {files.length} of {FILES.length} attached
        </span>
      </div>
    </div>
  );
}

function StatesStory() {
  return (
    <div className="flex flex-col gap-3">
      <Attachment state="idle">
        <AttachmentMedia>
          <FileIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>meeting-notes.txt</AttachmentTitle>
          <AttachmentDescription>Queued</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment state="uploading">
        <AttachmentMedia tone="danger">
          <FileTextIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>contract-draft.pdf</AttachmentTitle>
          <AttachmentDescription>Uploading · 62%</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <Spinner className="m-2 text-muted-foreground" />
        </AttachmentActions>
      </Attachment>
      <Attachment state="processing">
        <AttachmentMedia variant="image">
          {/* biome-ignore lint/performance/noImgElement: a fixed-size inline preview */}
          <img src={PHOTO} alt="" />
          <Spinner />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>launch-hero.webp</AttachmentTitle>
          <AttachmentDescription>Reading image…</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment state="error">
        <AttachmentMedia tone="warning">
          <FileArchiveIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>brand-assets.zip</AttachmentTitle>
          <AttachmentDescription>Upload failed</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label="Retry upload">
            <RotateCwIcon />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
      <Attachment>
        <AttachmentMedia tone="success">
          <FileSpreadsheetIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>q3-channel-performance.xlsx</AttachmentTitle>
          <AttachmentDescription>Spreadsheet · 90 KB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
    </div>
  );
}

function SizesStory() {
  return (
    <div className="flex flex-col items-start gap-3">
      {(["default", "sm", "xs"] as const).map((size) => (
        <Attachment key={size} size={size}>
          <AttachmentMedia tone="danger">
            <FileTextIcon />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>project-brief.pdf</AttachmentTitle>
            <AttachmentDescription>PDF document · 805 KB</AttachmentDescription>
          </AttachmentContent>
        </Attachment>
      ))}
    </div>
  );
}

function GeneratedFilesStory() {
  return (
    <div className="flex w-full max-w-90 flex-col gap-2">
      {FILES.slice(0, 3).map((file) => {
        const Icon = file.icon;
        return (
          <Attachment key={file.name} className="w-full border-transparent">
            <AttachmentMedia tone={file.tone}>
              <Icon />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{file.name}</AttachmentTitle>
              <AttachmentDescription>{file.detail}</AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction
                aria-label={`Download ${file.name}`}
                render={<a href="#download" download={file.name} />}
                nativeButton={false}
              >
                <DownloadIcon />
              </AttachmentAction>
            </AttachmentActions>
          </Attachment>
        );
      })}
    </div>
  );
}

function VerticalStory() {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <Attachment orientation="vertical">
        <AttachmentMedia variant="image">
          {/* biome-ignore lint/performance/noImgElement: a fixed-size inline preview */}
          <img src={PHOTO} alt="Sunset over hills" />
        </AttachmentMedia>
        <AttachmentActions>
          <AttachmentAction aria-label="Remove sunset.png">
            <XIcon />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
      <Attachment orientation="vertical" state="uploading">
        <AttachmentMedia variant="image">
          {/* biome-ignore lint/performance/noImgElement: a fixed-size inline preview */}
          <img src={PHOTO} alt="" />
          <Spinner />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>sunset.png</AttachmentTitle>
          <AttachmentDescription>Uploading</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment orientation="vertical">
        <AttachmentMedia tone="primary">
          <ImageIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>wireframe.fig</AttachmentTitle>
          <AttachmentDescription>2.1 MB</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label="Remove wireframe.fig">
            <XIcon />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
    </div>
  );
}

function ClickableStory() {
  const [opened, setOpened] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-3">
      <Attachment>
        <AttachmentTrigger
          aria-label="Open project-brief.pdf"
          onClick={() => setOpened("project-brief.pdf")}
        />
        <AttachmentMedia tone="danger">
          <FileTextIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>project-brief.pdf</AttachmentTitle>
          <AttachmentDescription>PDF document · 805 KB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <p className="text-sm text-muted-foreground">
        {opened ? `Opened ${opened}` : "Click the card to open it."}
      </p>
    </div>
  );
}

function GroupStory() {
  return (
    <AttachmentGroup className="w-full">
      {FILES.map((file) => {
        const Icon = file.icon;
        return (
          <Attachment key={file.name}>
            <AttachmentMedia tone={file.tone}>
              <Icon />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{file.name}</AttachmentTitle>
              <AttachmentDescription>{file.detail}</AttachmentDescription>
            </AttachmentContent>
          </Attachment>
        );
      })}
    </AttachmentGroup>
  );
}

export const stories: StoryFile = {
  description:
    "File and image cards for chat composers and messages, with upload states.",
  stories: [
    {
      name: "Composer",
      description:
        "Cards in a prompt input. Added cards fade and scale in; remove them with the action.",
      render: ComposerStory,
    },
    {
      name: "States",
      description:
        "Queued, uploading (the name shimmers), processing, failed, and done.",
      render: StatesStory,
    },
    {
      name: "Sizes",
      render: SizesStory,
    },
    {
      name: "Generated files",
      description:
        "Files an assistant created, on a borderless card with a download action.",
      render: GeneratedFilesStory,
    },
    {
      name: "Vertical",
      description:
        "Tiles for pictures. The remove action shows on hover and focus.",
      render: VerticalStory,
    },
    {
      name: "Clickable",
      description: "A trigger over the whole card.",
      render: ClickableStory,
    },
    {
      name: "Group",
      description: "A horizontally scrolling row.",
      layout: "padded",
      render: GroupStory,
    },
  ],
};
