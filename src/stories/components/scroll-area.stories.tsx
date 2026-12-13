import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";

const PARAGRAPHS = Array.from({ length: 10 }, (_, index) => `p-${index}`);
const CARDS = Array.from({ length: 10 }, (_, index) => `card-${index}`);
const TILES = [
  "from-danger-soft to-warning-soft",
  "from-success-soft to-primary-soft",
  "from-warning-soft to-success-soft",
] as const;

const LOREM =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Nullam pulvinar risus non risus hendrerit venenatis. Pellentesque sit amet hendrerit risus, sed porttitor quam. Morbi accumsan cursus enim, sed ultricies sapien.";

function Lorem() {
  return (
    <div className="space-y-4">
      {PARAGRAPHS.map((key) => (
        <p key={key}>{LOREM}</p>
      ))}
    </div>
  );
}

function CardStrip() {
  return (
    <div className="flex w-max flex-row gap-4 p-4">
      {CARDS.map((key, index) => (
        <div key={key} className="flex min-w-[200px] flex-row gap-3 p-1">
          <div
            aria-hidden="true"
            className={`aspect-square size-16 shrink-0 rounded-xl bg-linear-to-br sm:size-20 ${TILES[index % TILES.length]}`}
          />
          <div className="flex flex-1 flex-col justify-center gap-1">
            <p className="text-sm font-medium">Bridging the Future</p>
            <p className="text-xs text-muted-foreground">Today, 6:30 PM</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Scrollable content that fades out at any edge with more to scroll (HeroUI ScrollShadow), with a thin themed scrollbar.",
  stories: [
    {
      name: "Default",
      render: () => (
        <div className="w-full sm:max-w-sm">
          <ScrollArea className="h-[240px]">
            <div className="p-4">
              <Lorem />
            </div>
          </ScrollArea>
        </div>
      ),
    },
    {
      name: "Orientation",
      render: () => (
        <div className="w-full sm:max-w-sm">
          <div className="mb-8 w-full">
            <h4 className="mb-2 text-sm font-semibold">Vertical</h4>
            <Card className="w-full p-0">
              <ScrollArea className="h-[240px]" orientation="vertical">
                <div className="p-4">
                  <Lorem />
                </div>
              </ScrollArea>
            </Card>
          </div>
          <div className="w-full">
            <h4 className="mb-2 text-sm font-semibold">Horizontal</h4>
            <Card className="w-full p-0">
              <ScrollArea orientation="horizontal">
                <CardStrip />
              </ScrollArea>
            </Card>
          </div>
        </div>
      ),
    },
    {
      name: "Shadow size",
      description: "`size={80}` doubles the fade.",
      render: () => (
        <div className="w-full sm:max-w-sm">
          <ScrollArea className="h-[240px]" size={80}>
            <div className="p-4">
              <Lorem />
            </div>
          </ScrollArea>
        </div>
      ),
    },
    {
      name: "With card",
      render: () => (
        <Card className="max-w-[400px]">
          <CardHeader>
            <CardTitle>Terms and Conditions</CardTitle>
            <CardDescription>Please review before proceeding</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[300px]" size={80}>
              <div className="px-4">
                <Lorem />
              </div>
            </ScrollArea>
          </CardContent>
          <CardFooter className="mt-4 flex flex-row gap-2">
            <Button className="flex-1" variant="secondary">
              Cancel
            </Button>
            <Button className="flex-1">Accept</Button>
          </CardFooter>
        </Card>
      ),
    },
    {
      name: "Hide scroll bar",
      render: () => (
        <div className="w-full sm:max-w-sm">
          <ScrollArea className="h-[240px]" hideScrollBar>
            <div className="p-4">
              <Lorem />
            </div>
          </ScrollArea>
        </div>
      ),
    },
    {
      name: "Both axes",
      render: () => (
        <ScrollArea className="h-[240px] w-80" orientation="both">
          <div className="w-[640px] p-4">
            <Lorem />
          </div>
        </ScrollArea>
      ),
    },
  ],
};
