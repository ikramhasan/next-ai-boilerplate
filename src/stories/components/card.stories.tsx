import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleDollarSignIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Surface,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const CARD_VARIANTS = [
  {
    variant: "transparent",
    title: "Transparent",
    description: "Minimal prominence with transparent background",
    content: "Use for less important content or nested cards",
  },
  {
    variant: "default",
    title: "Default",
    description: "Standard card appearance (bg-surface)",
    content: "The default card variant for most use cases",
  },
  {
    variant: "secondary",
    title: "Secondary",
    description: "Medium prominence (bg-surface-secondary)",
    content: "Use to draw moderate attention",
  },
  {
    variant: "tertiary",
    title: "Tertiary",
    description: "Higher prominence (bg-surface-tertiary)",
    content: "Use for primary or featured content",
  },
] as const;

const SURFACE_VARIANTS = [
  ["default", "Default", "bg-surface"],
  ["secondary", "Secondary", "bg-surface-secondary"],
  ["tertiary", "Tertiary", "bg-surface-tertiary"],
  ["transparent", "Transparent", "no background"],
] as const;

const PRO_FEATURES = [
  "Unlimited projects and collaborators",
  "Priority support with 24h response",
  "Advanced analytics and exports",
] as const;

function CreatorHubLink() {
  return (
    <a
      href="https://heroui.com"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-link underline-offset-4 outline-none hover:underline focus-visible:focus-ring"
    >
      Creator Hub
      <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
    </a>
  );
}

function Thumbnail({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`shrink-0 overflow-hidden rounded-2xl bg-linear-to-br from-danger-soft via-warning-soft to-primary-soft ${className ?? ""}`}
    />
  );
}

export const stories: StoryFile = {
  description:
    "Flexible container for grouping related content and actions, plus the Surface it is built on.",
  stories: [
    {
      name: "Default",
      render: () => (
        <Card className="w-[400px]">
          <CircleDollarSignIcon
            aria-label="Dollar sign icon"
            role="img"
            className="size-6 text-primary"
          />
          <CardHeader>
            <CardTitle>Become an Acme Creator!</CardTitle>
            <CardDescription>
              Visit the Acme Creator Hub to sign up today and start earning
              credits from your fans and followers.
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <CreatorHubLink />
          </CardFooter>
        </Card>
      ),
    },
    {
      name: "Variants",
      description:
        "Semantic prominence levels. Secondary and tertiary are filled insets without the surface shadow.",
      render: () => (
        <div className="flex flex-col gap-4">
          {CARD_VARIANTS.map((item) => (
            <Card key={item.variant} variant={item.variant} className="w-80">
              <CardHeader>
                <CardTitle>{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <p>{item.content}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ),
    },
    {
      name: "Horizontal layout",
      layout: "padded",
      render: () => (
        <Card className="w-full items-stretch md:flex-row">
          <Thumbnail className="h-[140px] w-full sm:h-[120px] sm:w-[120px]" />
          <div className="flex flex-1 flex-col gap-3">
            <CardHeader className="gap-1">
              <CardTitle className="pe-8">Become an ACME Creator!</CardTitle>
              <CardDescription>
                Lorem ipsum dolor sit amet consectetur. Sed arcu donec id
                aliquam dolor sed amet faucibus etiam.
              </CardDescription>
              <Button
                size="icon-xs"
                variant="tertiary"
                aria-label="Close banner"
                className="absolute end-3 top-3"
              >
                <XIcon />
              </Button>
            </CardHeader>
            <CardFooter className="mt-auto flex w-full flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col">
                <span className="text-sm font-medium text-foreground">
                  Only 10 spots
                </span>
                <span className="text-xs text-muted-foreground">
                  Submission ends Oct 10.
                </span>
              </div>
              <Button className="w-full sm:w-auto">Apply Now</Button>
            </CardFooter>
          </div>
        </Card>
      ),
    },
    {
      name: "With avatar",
      render: () => (
        <div className="flex flex-wrap gap-4">
          {[
            ["Indie Hackers", "148 members", "Martha", "M"],
            ["AI Builders", "362 members", "John", "J"],
          ].map(([title, members, author, initial]) => (
            <Card key={title} className="w-[200px] gap-2">
              <Thumbnail className="aspect-square w-14" />
              <CardHeader>
                <CardTitle>{title}</CardTitle>
                <CardDescription>{members}</CardDescription>
              </CardHeader>
              <CardFooter className="flex gap-2">
                <Avatar size="sm" className="size-5">
                  <AvatarFallback className="text-[10px]">
                    {initial}
                  </AvatarFallback>
                </Avatar>
                <span className="text-xs">By {author}</span>
              </CardFooter>
            </Card>
          ))}
        </div>
      ),
    },
    {
      name: "With action",
      description: "CardAction sits top-right of the title and description.",
      render: () => (
        <Card className="w-[380px]">
          <CardHeader>
            <CardTitle>Team members</CardTitle>
            <CardDescription>Invite people to collaborate.</CardDescription>
            <CardAction>
              <Button size="sm" variant="secondary">
                Invite
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              3 of 5 seats used on your plan.
            </p>
          </CardContent>
        </Card>
      ),
    },
    {
      name: "With form",
      render: () => (
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Login</CardTitle>
            <CardDescription>
              Enter your credentials to access your account
            </CardDescription>
          </CardHeader>
          <form className="contents">
            <CardContent>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="card-login-email">Email</Label>
                  <Input
                    id="card-login-email"
                    type="email"
                    placeholder="email@example.com"
                    variant="secondary"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="card-login-password">Password</Label>
                  <Input
                    id="card-login-password"
                    type="password"
                    placeholder="••••••••"
                    variant="secondary"
                  />
                </div>
              </div>
            </CardContent>
            <CardFooter className="mt-4 flex flex-col gap-2">
              <Button className="w-full" type="submit">
                Sign In
              </Button>
              <Button variant="link" className="text-sm">
                Forgot password?
              </Button>
            </CardFooter>
          </form>
        </Card>
      ),
    },
    {
      name: "Small",
      description: '`size="sm"`: 12px padding and 8px between sections.',
      render: () => (
        <Card size="sm" className="w-72">
          <CardHeader>
            <CardTitle>Storage</CardTitle>
            <CardDescription>12.4 GB of 20 GB used</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button size="sm" variant="tertiary">
              Manage
            </Button>
          </CardFooter>
        </Card>
      ),
    },
    {
      name: "Custom styles",
      render: () => (
        <Card className="relative w-full max-w-md overflow-hidden border border-primary/20 bg-linear-to-br from-primary/12 via-surface to-surface-secondary shadow-lg shadow-primary/10 dark:border-primary/30 dark:from-primary/20 dark:to-primary/8 dark:shadow-primary/5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -right-12 size-40 rounded-full bg-primary/20 blur-3xl dark:bg-primary/30"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-8 -left-8 size-28 rounded-full bg-primary/10 blur-2xl dark:bg-primary/20"
          />
          <CardHeader className="relative gap-3">
            <span className="w-fit rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-medium tracking-wide text-primary dark:bg-primary/25 dark:text-primary-soft-foreground">
              Recommended
            </span>
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary dark:bg-primary/20 dark:text-primary-soft-foreground">
                <StarIcon aria-hidden="true" className="size-5" />
              </div>
              <div className="flex flex-col gap-1">
                <CardTitle>Upgrade to Pro</CardTitle>
                <CardDescription>
                  Unlock team workflows and insights built for growing products.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="relative">
            <ul className="flex flex-col gap-2">
              {PRO_FEATURES.map((feature) => (
                <li
                  key={feature}
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <CheckIcon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                  {feature}
                </li>
              ))}
            </ul>
          </CardContent>
          <CardFooter className="relative flex-col gap-2 sm:flex-row">
            <Button className="w-full shadow-md shadow-primary/20">
              Upgrade now
            </Button>
            <Button className="w-full" variant="secondary">
              Compare plans
            </Button>
          </CardFooter>
        </Card>
      ),
    },
    {
      name: "Surface variants",
      description:
        "Surface is the bare background level a card or panel is built on.",
      render: () => (
        <div className="flex flex-col gap-4">
          {SURFACE_VARIANTS.map(([variant, label, token]) => (
            <div key={variant} className="flex flex-col gap-2">
              <p className="text-sm font-medium text-muted-foreground">
                {label}
              </p>
              <Surface
                variant={variant}
                className={`flex min-w-[320px] flex-col gap-3 rounded-3xl p-6 ${variant === "transparent" ? "border" : ""}`}
              >
                <h3 className="text-base font-semibold text-foreground">
                  Surface Content
                </h3>
                <p className="text-sm text-muted-foreground">
                  This is a {variant} surface variant. It uses {token}.
                </p>
              </Surface>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Surface with form fields",
      render: () => (
        <Surface className="flex min-w-[320px] flex-col gap-4 rounded-3xl p-6">
          <Input
            aria-label="Input"
            placeholder="Input with secondary variant"
            variant="secondary"
          />
          <Textarea
            aria-label="Textarea"
            placeholder="TextArea with secondary variant"
            variant="secondary"
          />
        </Surface>
      ),
    },
  ],
};
