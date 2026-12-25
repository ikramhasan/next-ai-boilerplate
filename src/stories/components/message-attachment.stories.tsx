import { RotateCcwIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageAttachmentFile,
  MessageAttachmentFiles,
  MessageAttachmentGallery,
  type MessageAttachmentImageData,
  MessageAttachments,
} from "@/components/ui/message-attachment";

// Inline SVG "photos" so the stories work offline: a sky gradient, a sun and
// two hills, at the given size.
function photo(width: number, height: number, hue: number, label: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 72%)"/><stop offset="1" stop-color="hsl(${hue + 30} 80% 88%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/><circle cx="${width * 0.72}" cy="${height * 0.32}" r="${Math.min(width, height) * 0.1}" fill="hsl(${hue + 50} 95% 92%)"/><path d="M0 ${height * 0.72} Q ${width * 0.3} ${height * 0.5} ${width * 0.6} ${height * 0.7} T ${width} ${height * 0.62} V ${height} H 0 Z" fill="hsl(${hue + 120} 35% 42%)"/><path d="M0 ${height * 0.85} Q ${width * 0.4} ${height * 0.7} ${width} ${height * 0.86} V ${height} H 0 Z" fill="hsl(${hue + 130} 40% 30%)"/><text x="24" y="${height - 24}" font-family="sans-serif" font-size="${Math.round(Math.min(width, height) / 12)}" fill="white" opacity="0.8">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const IMAGES: MessageAttachmentImageData[] = [
  {
    src: photo(1600, 1200, 200, "1"),
    alt: "Lake at dawn",
    width: 1600,
    height: 1200,
  },
  {
    src: photo(1200, 1600, 20, "2"),
    alt: "Canyon trail",
    width: 1200,
    height: 1600,
  },
  {
    src: photo(1920, 1080, 260, "3"),
    alt: "Night skyline",
    width: 1920,
    height: 1080,
  },
  {
    src: photo(1200, 1200, 140, "4"),
    alt: "Forest path",
    width: 1200,
    height: 1200,
  },
  {
    src: photo(1600, 900, 320, "5"),
    alt: "Desert dunes",
    width: 1600,
    height: 900,
  },
  { src: photo(1080, 1350, 80, "6"), alt: "Meadow", width: 1080, height: 1350 },
  {
    src: photo(1600, 1200, 180, "7"),
    alt: "Harbour",
    width: 1600,
    height: 1200,
  },
];

// A sent user message: attachments above the bubble, aligned to the end.
function UserTurn({
  images,
  files,
  text,
}: {
  images?: MessageAttachmentImageData[];
  files?: ReactNode;
  text?: string;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <Message align="end">
        <MessageContent>
          <MessageAttachments>
            {images ? <MessageAttachmentGallery images={images} /> : null}
            {files ? (
              <MessageAttachmentFiles>{files}</MessageAttachmentFiles>
            ) : null}
          </MessageAttachments>
          {text ? (
            <Bubble>
              <BubbleContent>{text}</BubbleContent>
            </Bubble>
          ) : null}
        </MessageContent>
      </Message>
    </div>
  );
}

function UsageStory() {
  return (
    <UserTurn
      images={IMAGES.slice(0, 2)}
      files={
        <>
          <MessageAttachmentFile
            name="Q3 board report.pdf"
            type="application/pdf"
            size={2_413_002}
            href="#"
          />
          <MessageAttachmentFile
            name="pipeline.csv"
            type="text/csv"
            size={84_210}
            href="#"
          />
        </>
      }
      text="Can you compare these photos with the numbers in the report?"
    />
  );
}

function CountsStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <UserTurn images={IMAGES.slice(0, 1)} text="One landscape image." />
      <UserTurn images={IMAGES.slice(1, 2)} text="One portrait image." />
      <UserTurn images={IMAGES.slice(0, 2)} text="Two." />
      <UserTurn images={IMAGES.slice(0, 3)} text="Three." />
      <UserTurn images={IMAGES.slice(0, 4)} text="Four." />
      <UserTurn images={IMAGES} text="Seven: the last tile shows +3." />
    </div>
  );
}

function FilesStory() {
  return (
    <UserTurn
      files={
        <>
          <MessageAttachmentFile
            name="Contract v3.pdf"
            type="application/pdf"
            size={412_000}
            href="#"
          />
          <MessageAttachmentFile
            name="forecast.xlsx"
            type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            size={1_902_331}
            href="#"
          />
          <MessageAttachmentFile
            name="notes.md"
            type="text/markdown"
            size={3_204}
            href="#"
          />
          <MessageAttachmentFile
            name="schema.json"
            type="application/json"
            size={918}
          />
          <MessageAttachmentFile
            name="design-assets.zip"
            type="application/zip"
            size={48_200_000}
          />
          <MessageAttachmentFile
            name="interview.m4a"
            type="audio/mp4"
            size={12_400_000}
          />
          <MessageAttachmentFile name="LICENSE" size={1_071} />
        </>
      }
    />
  );
}

// What the composer accepts besides images and PDFs, as the app sends them:
// the upload's media type and its real extension.
function DocumentsStory() {
  return (
    <UserTurn
      files={
        <>
          <MessageAttachmentFile
            name="Board brief.docx"
            type="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            size={2_413_002}
            href="#"
          />
          <MessageAttachmentFile
            name="Q3 review.pptx"
            type="application/vnd.openxmlformats-officedocument.presentationml.presentation"
            size={14_200_000}
            href="#"
          />
          <MessageAttachmentFile
            name="forecast.xlsx"
            type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            size={1_902_331}
            href="#"
          />
          <MessageAttachmentFile
            name="pipeline.csv"
            type="text/csv"
            size={84_210}
            href="#"
          />
          <MessageAttachmentFile
            name="export.tsv"
            type="text/tab-separated-values"
            size={12_400}
            href="#"
          />
          <MessageAttachmentFile
            name="README.md"
            type="text/markdown"
            size={3_204}
            href="#"
          />
          <MessageAttachmentFile
            name="meeting notes.txt"
            type="text/plain"
            href="#"
          />
          <MessageAttachmentFile
            name="orders.json"
            type="application/json"
            size={48_100}
            href="#"
          />
          <MessageAttachmentFile
            name="landing.html"
            type="text/html"
            size={22_700}
            href="#"
          />
          <MessageAttachmentFile
            name="feed.xml"
            type="application/xml"
            size={9_300}
            href="#"
          />
          <MessageAttachmentFile
            name="ci.yaml"
            type="application/yaml"
            size={2_150}
            href="#"
          />
        </>
      }
      text="Word, PowerPoint, Excel, CSV, TSV, Markdown, text, JSON, HTML, XML and YAML (a reloaded chat knows no size)."
    />
  );
}

function DocumentsWorstCaseStory() {
  return (
    <div className="ms-auto w-full max-w-xs rounded-2xl border border-dashed border-border p-2">
      <Message align="end">
        <MessageContent>
          <MessageAttachments>
            <MessageAttachmentFiles>
              <MessageAttachmentFile
                name="Quarterly_business_review_FINAL_v12_approved_by_Aleksandra_Wiśniewska-Kowalczyk.pptx"
                type="application/vnd.openxmlformats-officedocument.presentationml.presentation"
                size={20_971_520}
                href="#"
              />
              <MessageAttachmentFile
                name="財務報告書_2026年度_第3四半期.xlsx"
                type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                size={19_999_999}
                href="#"
              />
              <MessageAttachmentFile
                name="Sprawozdanie roczne — wersja ostateczna (poprawiona).docx"
                type="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                size={1_000}
                href="#"
              />
              <MessageAttachmentFile
                name="a.md"
                type="text/markdown"
                size={1}
                href="#"
              />
              <MessageAttachmentFile
                name="transactions-2019-2026-all-accounts-export.markdown"
                type="text/markdown"
                size={18_400_000}
                href="#"
              />
              <MessageAttachmentFile
                name="Q3 review.PPTX"
                type="application/vnd.openxmlformats-officedocument.presentationml.presentation"
                status="loading"
              />
            </MessageAttachmentFiles>
          </MessageAttachments>
        </MessageContent>
      </Message>
    </div>
  );
}

function StatesStory() {
  const images: MessageAttachmentImageData[] = [
    { ...IMAGES[0], status: "loading" } as MessageAttachmentImageData,
    { ...IMAGES[1], status: "error" } as MessageAttachmentImageData,
    { ...IMAGES[2], status: "expired" } as MessageAttachmentImageData,
    {
      src: "data:image/png;base64,AAAA",
      alt: "Broken image",
      width: 800,
      height: 800,
    },
  ];
  return (
    <UserTurn
      images={images}
      files={
        <>
          <MessageAttachmentFile
            name="Uploading report.pdf"
            type="application/pdf"
            size={2_000_000}
            status="loading"
          />
          <MessageAttachmentFile
            name="Old invoice.pdf"
            type="application/pdf"
            size={120_000}
            status="expired"
          />
          <MessageAttachmentFile
            name="corrupt.docx"
            type="application/msword"
            status="error"
          />
        </>
      }
      text="Loading, failed, expired, and an image that fails to decode."
    />
  );
}

// The images arrive one by one. Their tiles keep their shape the whole time.
function LoadingStory() {
  const [ready, setReady] = useState(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (ready >= 4) {
      return;
    }
    const timer = setTimeout(() => setReady(ready + 1), 900);
    return () => clearTimeout(timer);
  }, [ready]);

  const images = IMAGES.slice(0, 4).map((image, index) => ({
    ...image,
    status: index < ready ? ("ready" as const) : ("loading" as const),
  }));

  return (
    <div key={run} className="flex w-full flex-col gap-3">
      <UserTurn
        images={[
          {
            ...images[0],
            status: ready > 0 ? "ready" : "loading",
          } as MessageAttachmentImageData,
        ]}
        text="One image, loading."
      />
      <UserTurn images={images} text="Four images, loading in turn." />
      <Button
        variant="tertiary"
        size="xs"
        className="self-end"
        onClick={() => {
          setReady(0);
          setRun(run + 1);
        }}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  );
}

function WorstCaseStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="ms-auto w-full max-w-xs rounded-2xl border border-dashed border-border p-2">
        <Message align="end">
          <MessageContent>
            <MessageAttachments>
              <MessageAttachmentGallery
                images={[
                  {
                    src: photo(4000, 400, 40, "panorama"),
                    alt: "Panorama from the summit of Mont Blanc looking across the Aosta valley towards the Matterhorn",
                    width: 4000,
                    height: 400,
                  },
                ]}
              />
              <MessageAttachmentGallery
                images={[
                  {
                    src: photo(300, 3000, 100, "tall"),
                    alt: "A very tall screenshot",
                    width: 300,
                    height: 3000,
                  },
                ]}
              />
              <MessageAttachmentFiles>
                <MessageAttachmentFile
                  name="Quarterly_business_review_FINAL_v12_approved_by_Aleksandra_Wiśniewska-Kowalczyk.pdf"
                  type="application/pdf"
                  size={1_284_391_022}
                  href="#"
                />
                <MessageAttachmentFile
                  name="財務報告書_2026年度_第3四半期.xlsx"
                  size={0}
                />
                <MessageAttachmentFile name="a" size={1} />
                <MessageAttachmentFile
                  name="backup.tar.gz"
                  type="application/gzip"
                  size={5_400_000_000_000}
                />
              </MessageAttachmentFiles>
            </MessageAttachments>
          </MessageContent>
        </Message>
      </div>
      <UserTurn
        images={Array.from({ length: 48 }, (_, index) => ({
          src: photo(1200, 900, (index * 37) % 360, String(index + 1)),
          alt: `Scan ${index + 1}`,
          width: 1200,
          height: 900,
        }))}
        text="48 images: four show, the rest are +44 and still reachable in the preview."
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "How files appear inside a sent message. Images reserve their shape before they load and open a dialog preview with keyboard (←/→) and swipe navigation; documents are chips with a type tile, a middle-truncated name, and type · size.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "Two images and two documents above a user bubble.",
      render: UsageStory,
    },
    {
      name: "Counts",
      description:
        "One (landscape and portrait keep their shape), two, three, four, and more.",
      render: CountsStory,
    },
    {
      name: "Files",
      description: "PDF, spreadsheet, markdown, JSON, archive, audio, unknown.",
      render: FilesStory,
    },
    {
      name: "Documents",
      description:
        "Word, PowerPoint, Excel, CSV, TSV, Markdown, plain text, JSON, HTML, XML and YAML, each with its own tile and label.",
      render: DocumentsStory,
    },
    {
      name: "Documents worst case",
      description:
        "Long Polish and Japanese names, a .markdown extension kept visible, a 1 B file and an upper-case extension, in a 320px column.",
      render: DocumentsWorstCaseStory,
    },
    {
      name: "States",
      description:
        "Loading, failed, expired, and an image that fails to decode.",
      render: StatesStory,
    },
    {
      name: "Loading",
      description: "Images arrive one by one; nothing moves.",
      render: LoadingStory,
    },
    {
      name: "Worst case",
      description:
        "A 10:1 panorama and a 1:10 screenshot (clamped), very long and Japanese file names, 0 B, 1 B and 5.4 TB files, a 320px column, and 48 images.",
      render: WorstCaseStory,
    },
  ],
};
