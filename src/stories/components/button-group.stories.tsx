import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EllipsisIcon,
  GitForkIcon,
  GlobeIcon,
  ImageIcon,
  PinIcon,
  PlusIcon,
  QrCodeIcon,
  StarIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  TrashIcon,
  VideoIcon,
} from "lucide-react";
import type { ComponentProps } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ButtonGroup,
  ButtonGroupSeparator,
} from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type ButtonProps = ComponentProps<typeof Button>;

function Labeled({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function ThreeButtons({
  variant,
  size,
  disabled,
}: Pick<ButtonProps, "variant" | "size" | "disabled">) {
  return (
    <ButtonGroup>
      <Button variant={variant} size={size} disabled={disabled}>
        First
      </Button>
      <Button variant={variant} size={size} disabled={disabled}>
        <ButtonGroupSeparator />
        Second
      </Button>
      <Button variant={variant} size={size} disabled={disabled}>
        <ButtonGroupSeparator />
        Third
      </Button>
    </ButtonGroup>
  );
}

const ALIGN_ICONS = [
  ["Align left", AlignLeftIcon],
  ["Align center", AlignCenterIcon],
  ["Align right", AlignRightIcon],
  ["Justify", AlignJustifyIcon],
] as const;

function AlignmentGroup({
  orientation,
}: {
  orientation?: "horizontal" | "vertical";
}) {
  return (
    <ButtonGroup orientation={orientation}>
      {ALIGN_ICONS.map(([label, Icon], index) => (
        <Button key={label} variant="tertiary" size="icon" aria-label={label}>
          {index > 0 && (
            <ButtonGroupSeparator
              orientation={
                orientation === "vertical" ? "horizontal" : "vertical"
              }
            />
          )}
          <Icon />
        </Button>
      ))}
    </ButtonGroup>
  );
}

const MERGE_OPTIONS = [
  [
    "Create a merge commit",
    "All commits from this branch will be added to the base branch",
  ],
  [
    "Squash and merge",
    "The 14 commits from this branch will be combined into one commit in the base branch",
  ],
  [
    "Rebase and merge",
    "The 14 commits from this branch will be rebased and added to the base branch",
  ],
] as const;

export const stories: StoryFile = {
  description:
    "Group related buttons together with consistent styling and spacing.",
  stories: [
    {
      name: "Usage",
      render: () => (
        <div className="flex flex-col items-start gap-6">
          <ButtonGroup>
            <Button>Merge pull request</Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button size="icon" aria-label="More options" />}
              >
                <ButtonGroupSeparator />
                <ChevronDownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-w-72">
                {MERGE_OPTIONS.map(([label, description]) => (
                  <DropdownMenuItem
                    key={label}
                    className="flex-col items-start gap-1"
                  >
                    <span className="font-medium">{label}</span>
                    <span className="text-xs text-muted-foreground">
                      {description}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </ButtonGroup>
          <div className="flex flex-wrap gap-x-2 gap-y-4">
            <ButtonGroup>
              <Button variant="tertiary">
                <GitForkIcon className="size-3.5" />
                Fork
                <Badge variant="soft" color="accent" size="sm">
                  24
                </Badge>
              </Button>
              <Button
                variant="tertiary"
                size="icon"
                aria-label="More fork options"
              >
                <ButtonGroupSeparator />
                <ChevronDownIcon />
              </Button>
            </ButtonGroup>
            <ButtonGroup>
              <Button variant="tertiary" size="icon" aria-label="Show QR code">
                <QrCodeIcon />
              </Button>
              <Button variant="tertiary">
                <ButtonGroupSeparator />
                Scan to pay
              </Button>
            </ButtonGroup>
            <ButtonGroup>
              <Button variant="tertiary">
                <ThumbsUpIcon />
                <span className="text-xs font-semibold">2.4K</span>
              </Button>
              <Button variant="tertiary" size="icon" aria-label="Dislike">
                <ButtonGroupSeparator />
                <ThumbsDownIcon />
              </Button>
            </ButtonGroup>
            <ButtonGroup>
              <Button variant="tertiary">
                <StarIcon className="size-3.5" />
                Star
              </Button>
              <Button variant="tertiary" className="px-2">
                <ButtonGroupSeparator />
                <Badge variant="soft" color="accent" size="sm">
                  104
                </Badge>
              </Button>
            </ButtonGroup>
            <ButtonGroup>
              <Button variant="tertiary">
                <PinIcon />
                Pinned
              </Button>
              <Button
                variant="tertiary"
                size="icon"
                aria-label="More pin options"
              >
                <ButtonGroupSeparator />
                <ChevronDownIcon />
              </Button>
            </ButtonGroup>
          </div>
          <ButtonGroup>
            <Button variant="tertiary">
              <ChevronLeftIcon />
              Previous
            </Button>
            <Button variant="tertiary">
              <ButtonGroupSeparator />
              Next
              <ChevronRightIcon />
            </Button>
          </ButtonGroup>
          <ButtonGroup>
            <Button variant="tertiary">
              <ImageIcon />
              Photos
            </Button>
            <Button variant="tertiary">
              <ButtonGroupSeparator />
              <VideoIcon />
              Videos
            </Button>
            <Button variant="tertiary" size="icon" aria-label="More options">
              <ButtonGroupSeparator />
              <EllipsisIcon />
            </Button>
          </ButtonGroup>
          <ThreeButtons variant="tertiary" />
          <AlignmentGroup />
        </div>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="Primary">
            <ThreeButtons />
          </Labeled>
          <Labeled label="Secondary">
            <ThreeButtons variant="secondary" />
          </Labeled>
          <Labeled label="Tertiary">
            <ThreeButtons variant="tertiary" />
          </Labeled>
          <Labeled label="Outline">
            <ThreeButtons variant="outline" />
          </Labeled>
          <Labeled label="Ghost">
            <ThreeButtons variant="ghost" />
          </Labeled>
          <Labeled label="Danger">
            <ThreeButtons variant="destructive" />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex flex-col gap-4">
          <Labeled label="Small">
            <ThreeButtons variant="secondary" size="sm" />
          </Labeled>
          <Labeled label="Medium (default)">
            <ThreeButtons variant="secondary" />
          </Labeled>
          <Labeled label="Large">
            <ThreeButtons variant="secondary" size="lg" />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Orientation",
      render: () => (
        <div className="flex items-start gap-8">
          <Labeled label="Horizontal">
            <AlignmentGroup orientation="horizontal" />
          </Labeled>
          <Labeled label="Vertical">
            <AlignmentGroup orientation="vertical" />
          </Labeled>
        </div>
      ),
    },
    {
      name: "With icons",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="With icons">
            <ButtonGroup>
              <Button variant="secondary">
                <GlobeIcon />
                Search
              </Button>
              <Button variant="secondary">
                <ButtonGroupSeparator />
                <PlusIcon />
                Add
              </Button>
              <Button variant="secondary">
                <ButtonGroupSeparator />
                <TrashIcon />
                Delete
              </Button>
            </ButtonGroup>
          </Labeled>
          <Labeled label="Icon only buttons">
            <ButtonGroup>
              <Button variant="tertiary" size="icon" aria-label="Search">
                <GlobeIcon />
              </Button>
              <Button variant="tertiary" size="icon" aria-label="Add">
                <ButtonGroupSeparator />
                <PlusIcon />
              </Button>
              <Button variant="tertiary" size="icon" aria-label="Delete">
                <ButtonGroupSeparator />
                <TrashIcon />
              </Button>
            </ButtonGroup>
          </Labeled>
        </div>
      ),
    },
    {
      name: "Full width",
      render: () => (
        <div className="w-[400px] space-y-3">
          <ButtonGroup className="w-full *:flex-1">
            <Button>First</Button>
            <Button>
              <ButtonGroupSeparator />
              Second
            </Button>
            <Button>
              <ButtonGroupSeparator />
              Third
            </Button>
          </ButtonGroup>
          <ButtonGroup className="w-full *:flex-1">
            <Button size="icon" aria-label="Align left">
              <AlignLeftIcon />
            </Button>
            <Button size="icon" aria-label="Align center">
              <ButtonGroupSeparator />
              <AlignCenterIcon />
            </Button>
            <Button size="icon" aria-label="Align right">
              <ButtonGroupSeparator />
              <AlignRightIcon />
            </Button>
          </ButtonGroup>
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="All buttons disabled">
            <ThreeButtons disabled />
          </Labeled>
          <Labeled label="Group disabled, but one button overrides">
            <ButtonGroup>
              <Button disabled>First</Button>
              <Button disabled>
                <ButtonGroupSeparator />
                Second
              </Button>
              <Button>
                <ButtonGroupSeparator />
                Third (enabled)
              </Button>
            </ButtonGroup>
          </Labeled>
        </div>
      ),
    },
    {
      name: "Without separator",
      render: () => (
        <ButtonGroup>
          <Button>First</Button>
          <Button>Second</Button>
          <Button>Third</Button>
        </ButtonGroup>
      ),
    },
  ],
};
