import { CreditCardIcon, XIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertIndicator,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const STATUSES = [
  ["default", "Default", "General information for the user."],
  ["accent", "Accent", "Important information that needs attention."],
  ["success", "Success", "The action completed successfully."],
  ["warning", "Warning", "Something may need the user's attention."],
  ["destructive", "Danger", "Something went wrong and needs fixing."],
] as const;

function CloseAction() {
  return (
    <Button
      size="icon-xs"
      variant="tertiary"
      aria-label="Dismiss"
      className="size-6 text-muted-foreground md:size-6"
    >
      <XIcon />
    </Button>
  );
}

export const stories: StoryFile = {
  description:
    "Displays important messages and notifications with a status indicator.",
  layout: "padded",
  stories: [
    {
      name: "Basic",
      render: () => (
        <div className="grid w-full max-w-xl gap-4">
          <Alert>
            <AlertIndicator />
            <AlertTitle>New features available</AlertTitle>
            <AlertDescription>
              Check out our latest updates including dark mode support and
              improved accessibility features.
            </AlertDescription>
          </Alert>
          <Alert variant="accent">
            <AlertIndicator />
            <AlertTitle>Update available</AlertTitle>
            <AlertDescription>
              A new version of the application is available. Please refresh to
              get the latest features and bug fixes.
              <Button className="mt-2 flex sm:hidden" size="sm">
                Refresh
              </Button>
            </AlertDescription>
            <AlertAction className="hidden sm:flex">
              <Button size="sm">Refresh</Button>
            </AlertAction>
          </Alert>
          <Alert variant="destructive">
            <AlertIndicator />
            <AlertTitle>Unable to connect to server</AlertTitle>
            <AlertDescription>
              We're experiencing connection issues. Please try the following:
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm">
                <li>Check your internet connection</li>
                <li>Refresh the page</li>
                <li>Clear your browser cache</li>
              </ul>
              <Button
                className="mt-2 flex sm:hidden"
                size="sm"
                variant="destructive"
              >
                Retry
              </Button>
            </AlertDescription>
            <AlertAction className="hidden sm:flex">
              <Button size="sm" variant="destructive">
                Retry
              </Button>
            </AlertAction>
          </Alert>
          <Alert variant="success">
            <AlertIndicator />
            <AlertTitle>Profile updated successfully</AlertTitle>
            <AlertAction>
              <CloseAction />
            </AlertAction>
          </Alert>
          <Alert variant="accent">
            <AlertIndicator>
              <Spinner />
            </AlertIndicator>
            <AlertTitle>Processing your request</AlertTitle>
            <AlertDescription>
              Please wait while we sync your data. This may take a few moments.
            </AlertDescription>
          </Alert>
          <Alert variant="warning">
            <AlertIndicator />
            <AlertTitle>Scheduled maintenance</AlertTitle>
            <AlertDescription>
              Our services will be unavailable on Sunday, March 15th from 2:00
              AM to 6:00 AM UTC for scheduled maintenance.
            </AlertDescription>
          </Alert>
        </div>
      ),
    },
    {
      name: "Statuses",
      description:
        "The status tints the indicator and title with the soft colors.",
      render: () => (
        <div className="grid w-full max-w-xl gap-4">
          {STATUSES.map(([variant, title, description]) => (
            <Alert key={variant} variant={variant}>
              <AlertIndicator />
              <AlertTitle>{title}</AlertTitle>
              <AlertDescription>{description}</AlertDescription>
            </Alert>
          ))}
        </div>
      ),
    },
    {
      name: "Title only",
      render: () => (
        <div className="grid w-full max-w-xl gap-4">
          {STATUSES.map(([variant, title]) => (
            <Alert key={variant} variant={variant}>
              <AlertIndicator />
              <AlertTitle>{title} alert with a title only</AlertTitle>
              <AlertAction>
                <CloseAction />
              </AlertAction>
            </Alert>
          ))}
        </div>
      ),
    },
    {
      name: "Icon as child",
      description: "A bare icon works as the indicator too (shadcn style).",
      render: () => (
        <div className="grid w-full max-w-xl gap-4">
          <Alert variant="warning">
            <CreditCardIcon />
            <AlertTitle>Payment method expires soon</AlertTitle>
            <AlertDescription>
              Your Visa ending in 4242 expires on March 28.
            </AlertDescription>
          </Alert>
          <Alert>
            <AlertTitle>No indicator</AlertTitle>
            <AlertDescription>
              Without an indicator the text starts at the padding.
            </AlertDescription>
          </Alert>
        </div>
      ),
    },
    {
      name: "Custom styles",
      render: () => (
        <div className="w-full max-w-xl">
          <Alert
            variant="warning"
            className="relative overflow-hidden rounded-xl border border-warning/20 bg-linear-to-br from-warning/10 via-surface to-surface-secondary shadow-sm dark:border-warning/30 dark:from-warning/15 dark:to-warning/5"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-8 -right-8 size-28 rounded-full bg-warning/15 blur-2xl dark:bg-warning/25"
            />
            <AlertIndicator className="relative text-warning" />
            <AlertTitle className="relative">
              Payment method expires soon
            </AlertTitle>
            <AlertDescription className="relative">
              Your Visa ending in 4242 expires on March 28. Update billing to
              avoid interrupting your Pro subscription.
              <Button
                className="mt-3 flex sm:hidden"
                size="sm"
                variant="tertiary"
              >
                Update billing
              </Button>
            </AlertDescription>
            <AlertAction className="relative">
              <Button
                className="hidden sm:inline-flex"
                size="sm"
                variant="tertiary"
              >
                Update billing
              </Button>
              <CloseAction />
            </AlertAction>
          </Alert>
        </div>
      ),
    },
  ],
};
