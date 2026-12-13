import { ArrowRightIcon, MailIcon, PlusIcon, TrashIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const VARIANTS = [
  ["default", "Primary"],
  ["secondary", "Secondary"],
  ["tertiary", "Tertiary"],
  ["outline", "Outline"],
  ["ghost", "Ghost"],
  ["destructive", "Danger"],
  ["destructive-soft", "Danger Soft"],
  ["link", "Link"],
] as const;

export const stories: StoryFile = {
  description: "A clickable button with multiple variants and states.",
  stories: [
    {
      name: "Variants",
      render: () =>
        VARIANTS.map(([variant, label]) => (
          <Button key={variant} variant={variant}>
            {label}
          </Button>
        )),
    },
    {
      name: "Sizes",
      render: () => (
        <>
          <Button size="xs">Extra small</Button>
          <Button size="sm">Small</Button>
          <Button>Medium</Button>
          <Button size="lg">Large</Button>
        </>
      ),
    },
    {
      name: "With icons",
      render: () => (
        <>
          <Button>
            <MailIcon />
            Email
          </Button>
          <Button variant="secondary">
            <PlusIcon />
            Add Member
          </Button>
          <Button variant="tertiary">
            Next
            <ArrowRightIcon />
          </Button>
          <Button variant="destructive">
            <TrashIcon />
            Delete
          </Button>
        </>
      ),
    },
    {
      name: "Icon only",
      render: () => (
        <>
          <Button size="icon-xs" variant="tertiary" aria-label="Add">
            <PlusIcon />
          </Button>
          <Button size="icon-sm" variant="tertiary" aria-label="Add">
            <PlusIcon />
          </Button>
          <Button size="icon" aria-label="Add">
            <PlusIcon />
          </Button>
          <Button size="icon-lg" variant="ghost" aria-label="Add">
            <PlusIcon />
          </Button>
        </>
      ),
    },
    {
      name: "Loading and disabled",
      render: () => (
        <>
          <Button disabled>
            <Spinner />
            Uploading...
          </Button>
          <Button disabled variant="secondary">
            Disabled
          </Button>
        </>
      ),
    },
  ],
};
