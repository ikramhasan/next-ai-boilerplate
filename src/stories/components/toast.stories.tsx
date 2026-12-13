import { HardDriveIcon, StarIcon, UsersIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { createToastManager, Toaster, toast } from "@/components/ui/toast";

const PLACEMENTS = [
  "top-start",
  "top",
  "top-end",
  "bottom-start",
  "bottom",
  "bottom-end",
] as const;

type Placement = (typeof PLACEMENTS)[number];
type ToastManager = ReturnType<typeof createToastManager>;

// One queue per placement, each with its own region (HeroUI's example does
// the same with a ToastQueue per placement). Created on first render: story
// modules are also loaded on the server, where the client-only manager
// factory can't be called.
const managers = new Map<string, ToastManager>();

function getManager(key: Placement | "expanded") {
  let manager = managers.get(key);
  if (!manager) {
    manager = createToastManager();
    managers.set(key, manager);
  }
  return manager;
}

const TERTIARY_ACTION =
  "bg-default text-default-foreground hover:bg-default-hover active:bg-default-hover";

function delay<T>(ms: number, value: T, fail = false) {
  return new Promise<T>((resolve, reject) => {
    setTimeout(() => {
      if (fail) {
        reject(new Error("Network error. Please try again."));
      } else {
        resolve(value);
      }
    }, ms);
  });
}

function showDefault() {
  const id = toast.add({
    title: "You have been invited to join a team",
    description: "Bob sent you an invitation to join HeroUI team",
    data: { indicator: <UsersIcon /> },
    actionProps: {
      children: "Dismiss",
      className: TERTIARY_ACTION,
      onClick: () => toast.close(id),
    },
  });
}

function showAccent() {
  const id = toast.add({
    title: "You have 2 credits left",
    description: "Get a paid plan for more credits",
    type: "info",
    actionProps: { children: "Upgrade", onClick: () => toast.close(id) },
  });
}

function showSuccess() {
  const id = toast.add({
    title: "You have upgraded your plan",
    description: "You can continue using HeroUI Chat",
    type: "success",
    actionProps: {
      children: "Billing",
      className: "bg-success text-success-foreground hover:bg-success-hover",
      onClick: () => toast.close(id),
    },
  });
}

function showWarning() {
  const id = toast.add({
    title: "You have no credits left",
    description: "Upgrade to a paid plan to continue",
    type: "warning",
    actionProps: {
      children: "Upgrade",
      className: "bg-warning text-warning-foreground hover:bg-warning-hover",
      onClick: () => toast.close(id),
    },
  });
}

function showDanger() {
  const id = toast.add({
    title: "Storage is full",
    description:
      "Remove files to release space. Adding more text to demonstrate longer content display",
    type: "error",
    data: { indicator: <HardDriveIcon /> },
    actionProps: {
      children: "Remove",
      className: "bg-danger text-danger-foreground hover:bg-danger-hover",
      onClick: () => toast.close(id),
    },
  });
}

function showCreatingEvent() {
  const id = toast.add({
    title: "Creating event...",
    type: "loading",
    timeout: 0,
  });
  setTimeout(() => {
    toast.update(id, {
      title: "Event created",
      type: "success",
      timeout: 4000,
    });
  }, 2000);
}

export const stories: StoryFile = {
  description:
    "Stacked notifications with status tones, placements, swipe to dismiss and promise states.",
  stories: [
    {
      name: "Default",
      render: () => (
        <Button size="sm" variant="secondary" onClick={showDefault}>
          Show toast
        </Button>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex max-w-xl flex-wrap items-center justify-center gap-4">
          <Button size="sm" variant="tertiary" onClick={showDefault}>
            Default toast
          </Button>
          <Button size="sm" variant="secondary" onClick={showAccent}>
            Accent toast
          </Button>
          <Button
            size="sm"
            variant="tertiary"
            className="text-success-soft-foreground"
            onClick={showSuccess}
          >
            Success toast
          </Button>
          <Button
            size="sm"
            variant="tertiary"
            className="text-warning-soft-foreground"
            onClick={showWarning}
          >
            Warning toast
          </Button>
          <Button size="sm" variant="destructive-soft" onClick={showDanger}>
            Danger toast
          </Button>
        </div>
      ),
    },
    {
      name: "Placements",
      render: () => (
        <div className="flex max-w-xs flex-wrap justify-center gap-2">
          {PLACEMENTS.map((placement) => (
            <Toaster
              key={placement}
              toastManager={getManager(placement)}
              placement={placement}
            />
          ))}
          {PLACEMENTS.map((placement) => (
            <Button
              key={placement}
              size="sm"
              variant="secondary"
              onClick={() =>
                getManager(placement).add({
                  title: "Event created",
                  description: "Event has been created",
                })
              }
            >
              {placement.replace("-", " ")}
            </Button>
          ))}
        </div>
      ),
    },
    {
      name: "Expanded stack",
      description: "`expanded` keeps the stack fanned out.",
      render: () => (
        <>
          <Toaster toastManager={getManager("expanded")} expanded />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              getManager("expanded").add({ title: "Simple message" });
              setTimeout(() => {
                getManager("expanded").add({
                  title: "Operation completed",
                  type: "success",
                });
              }, 400);
              setTimeout(() => {
                getManager("expanded").add({
                  title: "New update available",
                  type: "info",
                });
              }, 800);
            }}
          >
            Show 3 toasts
          </Button>
        </>
      ),
    },
    {
      name: "Simple toasts",
      render: () => (
        <div className="flex max-w-xl flex-wrap items-center justify-center gap-4">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => toast.add({ title: "Simple message" })}
          >
            Default
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast.add({ title: "Operation completed", type: "success" })
            }
          >
            Success
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast.add({ title: "New update available", type: "info" })
            }
          >
            Info
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast.add({
                title: "Please check your settings",
                type: "warning",
              })
            }
          >
            Warning
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast.add({ title: "Something went wrong", type: "error" })
            }
          >
            Error
          </Button>
        </div>
      ),
    },
    {
      name: "Custom indicators",
      render: () => (
        <div className="flex flex-wrap justify-center gap-4">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast.add({
                title: "Custom icon indicator",
                data: { indicator: <StarIcon /> },
              })
            }
          >
            Custom indicator
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast.add({
                title: "No indicator",
                description: "Pass `indicator: null` to hide it.",
                data: { indicator: null },
              })
            }
          >
            No indicator
          </Button>
        </div>
      ),
    },
    {
      name: "Promise and loading",
      render: () => (
        <div className="flex max-w-2xl flex-wrap items-center justify-center gap-4">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              toast.promise(
                delay(2000, { filename: "document.pdf", size: 1024 }),
                {
                  loading: "Uploading file...",
                  success: (file) =>
                    `File ${file.filename} uploaded (${file.size}KB)`,
                  error: "Failed to upload file",
                },
              );
            }}
          >
            Upload file
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              toast.promise(delay(2000, null, true), {
                loading: "Creating event...",
                success: "Event created",
                error: (error: Error) => error.message,
              });
            }}
          >
            Create event (error)
          </Button>
          <Button size="sm" variant="secondary" onClick={showCreatingEvent}>
            Manual loading
          </Button>
        </div>
      ),
    },
  ],
};
