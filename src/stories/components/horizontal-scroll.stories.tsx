import type { StoryFile } from "@/components/storyboard/types";
import { HorizontalScroll } from "@/components/ui/horizontal-scroll";

const COLUMNS = Array.from({ length: 24 }, (_, index) => `Column ${index + 1}`);

function Row({ columns }: { columns: readonly string[] }) {
  return (
    <div className="flex w-max gap-6 p-3 text-sm">
      {columns.map((column) => (
        <span key={column}>{column}</span>
      ))}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Content wider than its place scrolls sideways, with the arrow keys too.",
  layout: "padded",
  stories: [
    {
      name: "Wider than its place",
      render: () => (
        <HorizontalScroll>
          <Row columns={COLUMNS} />
        </HorizontalScroll>
      ),
    },
    {
      name: "Fits",
      description: "Not a tab stop.",
      render: () => (
        <HorizontalScroll>
          <Row columns={COLUMNS.slice(0, 3)} />
        </HorizontalScroll>
      ),
    },
  ],
};
