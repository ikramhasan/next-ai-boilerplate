import { ActivityBlock } from "@/components/chat/activity-block";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { AttachmentSourceProvider } from "@/components/chat/message-parts";
import type { ToolPartData } from "@/components/chat/tool-part";
import type { StoryFile } from "@/components/storyboard/types";

const CHART_ID = "01a273dc-8194-74ba-be96-4a3e7ea62e09";
const FILE_ID = "01a273dc-8194-74ba-be96-4a3e7ea62e10";

const CHART = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#fff"/><path d="M60 40V350H760" fill="none" stroke="#d4d4d8" stroke-width="2"/><path d="M80 300 210 270 340 280 470 190 600 160 730 70" fill="none" stroke="#2563eb" stroke-width="6" stroke-linejoin="round"/></svg>',
)}`;

/** Stands in for `/api/attachments/<id>`, which needs a signed-in user. */
const source = (id: string) => (id === CHART_ID ? CHART : `#${id}`);

const image = `![Monthly sales](/api/attachments/${CHART_ID})`;
const file = (name: string) => `[${name}](/api/attachments/${FILE_ID})`;

const render = (markdown: string) => () => (
  <AttachmentSourceProvider source={source}>
    <div className="w-full max-w-2xl">
      <AnswerMarkdown>{markdown}</AnswerMarkdown>
    </div>
  </AttachmentSourceProvider>
);

const saved = (name: string, state = "output-available") => ({
  type: "tool-saveFile",
  toolCallId: `save-${name}-${state}`,
  state,
  input: { url: "https://example.com/f", name },
  ...(state === "output-available"
    ? { output: { url: `/api/attachments/${FILE_ID}`, name } }
    : {}),
  ...(state === "output-error" ? { errorText: "Too large." } : {}),
});

const activity = (parts: ToolPartData[], active = false) => (
  <ActivityBlock
    active={active}
    items={parts.map((part) => ({ kind: "tool", key: part.toolCallId, part }))}
  />
);

const SavedRows = () => (
  <div className="flex w-full max-w-2xl flex-col gap-2">
    {activity([saved("Monthly sales.png", "input-available")], true)}
    {activity([saved("Monthly sales.webp")])}
    {activity([saved("Monthly sales.webp"), saved("Sales report.pdf")])}
    {activity([saved("Sales.csv"), saved("Report.pdf", "output-error")])}
    {activity([saved("Report.pdf", "output-error")])}
  </div>
);

export const stories: StoryFile = {
  description:
    "Files the model saved: an image stands in the answer, another file is a download.",
  stories: [
    {
      name: "Image",
      render: render(
        `Online sales passed in-store in July:\n\n${image}\n\nThey kept climbing until December.`,
      ),
    },
    {
      name: "Image streaming",
      render: render("Online sales passed in-store in July:\n\n![Monthly sa"),
    },
    {
      name: "Files",
      render: render(
        `Here are both:\n\n${file("Sales report.pdf")}\n${file("Monthly sales.xlsx")}\n\nThe numbers are also in ${file("the CSV")}.`,
      ),
    },
    {
      name: "Saving",
      render: SavedRows,
    },
    {
      name: "Long names",
      render: render(
        `${file("Quarterly_revenue_reconciliation_by_region_and_channel_final_v12_reviewed.xlsx")}\n${file("মাসিক বিক্রয় প্রতিবেদন.pdf")}\n${file("a.csv")}`,
      ),
    },
  ],
};
