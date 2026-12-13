import {
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  ClockIcon,
  InfoIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { Fragment } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

const SIZES = [
  ["lg", "Lg"],
  ["default", "Md"],
  ["sm", "Sm"],
] as const;
const VARIANTS = ["primary", "secondary", "tertiary", "soft"] as const;
const COLORS = ["accent", "default", "success", "warning", "danger"] as const;

function Dot() {
  return <CircleIcon className="size-1.5 fill-current" />;
}

export const stories: StoryFile = {
  description:
    "A compact label for statuses, categories, and counts (HeroUI Chip).",
  stories: [
    {
      name: "Usage",
      render: () => (
        <>
          <Badge variant="secondary">Default</Badge>
          <Badge variant="secondary" color="accent">
            Accent
          </Badge>
          <Badge variant="secondary" color="success">
            Success
          </Badge>
          <Badge variant="secondary" color="warning">
            Warning
          </Badge>
          <Badge variant="secondary" color="danger">
            Danger
          </Badge>
        </>
      ),
    },
    {
      name: "Variants",
      layout: "padded",
      render: () => (
        <div className="flex flex-col gap-8 overflow-x-auto">
          {SIZES.map(([size, label], index) => (
            <Fragment key={size}>
              <div className="flex flex-col gap-4">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {label}
                </h3>
                <div className="flex items-center gap-3">
                  <div className="w-24 shrink-0" />
                  {COLORS.map((color) => (
                    <div
                      key={color}
                      className="flex w-[130px] shrink-0 items-center justify-center"
                    >
                      <span className="text-xs text-muted-foreground capitalize">
                        {color}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-3">
                  {VARIANTS.map((variant) => (
                    <div key={variant} className="flex items-center gap-3">
                      <div className="w-24 shrink-0 text-sm text-muted-foreground capitalize">
                        {variant}
                      </div>
                      {COLORS.map((color) => (
                        <div
                          key={color}
                          className="flex w-[130px] shrink-0 items-center justify-center"
                        >
                          <Badge variant={variant} color={color} size={size}>
                            <CircleDashedIcon className="size-4" />
                            Label
                            <CircleDashedIcon className="size-4" />
                          </Badge>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              {index < SIZES.length - 1 && <Separator />}
            </Fragment>
          ))}
        </div>
      ),
    },
    {
      name: "Statuses",
      render: () => (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="primary">
              <Dot />
              Default
            </Badge>
            <Badge variant="primary" color="success">
              <Dot />
              Active
            </Badge>
            <Badge variant="primary" color="warning">
              <Dot />
              Pending
            </Badge>
            <Badge variant="primary" color="danger">
              <Dot />
              Inactive
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="secondary">
              <InfoIcon />
              New Feature
            </Badge>
            <Badge variant="secondary" color="success">
              <CheckIcon />
              Available
            </Badge>
            <Badge variant="secondary" color="warning">
              <TriangleAlertIcon />
              Beta
            </Badge>
            <Badge variant="secondary" color="danger">
              <BanIcon />
              Deprecated
            </Badge>
          </div>
        </div>
      ),
    },
    {
      name: "With icons",
      render: () => (
        <>
          <Badge variant="secondary">
            <Dot />
            Information
          </Badge>
          <Badge variant="secondary" color="success">
            <CircleCheckIcon />
            Completed
          </Badge>
          <Badge variant="secondary" color="warning">
            <ClockIcon />
            Pending
          </Badge>
          <Badge variant="secondary" color="danger">
            <XIcon />
            Failed
          </Badge>
          <Badge variant="secondary" color="accent">
            Label
            <ChevronDownIcon />
          </Badge>
        </>
      ),
    },
    {
      name: "shadcn variants",
      description:
        "The original variants, mapped to their closest HeroUI look. `default` is solid primary and `destructive` is soft danger.",
      render: () => (
        <>
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="ghost">Ghost</Badge>
          <Badge
            variant="link"
            render={<a href="https://heroui.com/docs/react/components/chip" />}
          >
            Link
          </Badge>
        </>
      ),
    },
  ],
};
