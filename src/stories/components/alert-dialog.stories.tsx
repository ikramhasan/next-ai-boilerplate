import { LogOutIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

const STATUSES = [
  {
    status: "primary",
    trigger: "Sign Out",
    title: "Sign out of your account?",
    body: "You'll need to sign in again to access your account. Any unsaved changes will be lost.",
    cancel: "Stay Signed In",
    confirm: "Sign Out",
    triggerClassName:
      "bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft-hover",
    action: "default",
  },
  {
    status: "success",
    trigger: "Complete Task",
    title: "Complete this task?",
    body: "This will mark the task as complete and notify all team members. The task will be moved to your completed list.",
    cancel: "Not Yet",
    confirm: "Mark Complete",
    triggerClassName:
      "bg-success-soft text-success-soft-foreground hover:bg-success-soft-hover",
    action: "default",
  },
  {
    status: "warning",
    trigger: "Discard Changes",
    title: "Discard unsaved changes?",
    body: "You have unsaved changes that will be permanently lost. Are you sure you want to discard them?",
    cancel: "Keep Editing",
    confirm: "Discard",
    triggerClassName:
      "bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft-hover",
    action: "default",
  },
  {
    status: "danger",
    trigger: "Delete Account",
    title: "Delete your account?",
    body: "This will permanently delete your account and remove all your data from our servers. This action is irreversible.",
    cancel: "Cancel",
    confirm: "Delete Account",
    triggerClassName:
      "bg-danger-soft text-danger-soft-foreground hover:bg-danger-soft-hover",
    action: "destructive",
  },
] as const;

const SIZES = ["xs", "sm", "md", "lg", "cover"] as const;

function Basic() {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="destructive" />}>
        Delete Project
      </AlertDialogTrigger>
      <AlertDialogContent className="sm:max-w-[400px]">
        <AlertDialogHeader>
          <AlertDialogMedia status="danger" />
          <AlertDialogTitle>Delete project permanently?</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p>
            This will permanently delete <strong>My Awesome Project</strong> and
            all of its data. This action cannot be undone.
          </p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogCancel variant="destructive">
            Delete Project
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Statuses() {
  return STATUSES.map((example) => (
    <AlertDialog key={example.status}>
      <AlertDialogTrigger
        render={<Button className={example.triggerClassName} />}
      >
        {example.trigger}
      </AlertDialogTrigger>
      <AlertDialogContent className="sm:max-w-[400px]">
        <AlertDialogHeader>
          <AlertDialogMedia status={example.status} />
          <AlertDialogTitle>{example.title}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p>{example.body}</p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{example.cancel}</AlertDialogCancel>
          <AlertDialogCancel variant={example.action}>
            {example.confirm}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ));
}

function Sizes() {
  return SIZES.map((size) => (
    <AlertDialog key={size}>
      <AlertDialogTrigger render={<Button variant="secondary" />}>
        {size.charAt(0).toUpperCase() + size.slice(1)}
      </AlertDialogTrigger>
      <AlertDialogContent size={size}>
        <AlertDialogHeader>
          <AlertDialogMedia status="primary" />
          <AlertDialogTitle>Size: {size}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p>
            This alert dialog uses the <code>{size}</code> size. On phones it is
            close to full width.
          </p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogCancel variant="default">Confirm</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ));
}

function CustomIcon() {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="secondary" />}>
        Custom icon
      </AlertDialogTrigger>
      <AlertDialogContent className="sm:max-w-[400px]">
        <AlertDialogHeader>
          <AlertDialogMedia status="warning">
            <LogOutIcon />
          </AlertDialogMedia>
          <AlertDialogTitle>Leave this workspace?</AlertDialogTitle>
          <AlertDialogDescription>
            You'll lose access to its projects until someone invites you back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Stay</AlertDialogCancel>
          <AlertDialogCancel variant="destructive">Leave</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function NoIcon() {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="secondary" />}>
        Without icon
      </AlertDialogTrigger>
      <AlertDialogContent className="sm:max-w-[400px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Archive 3 conversations?</AlertDialogTitle>
          <AlertDialogDescription>
            Archived conversations move out of your inbox. You can restore them
            at any time.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogCancel variant="default">Archive</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const stories: StoryFile = {
  description:
    "A modal dialog for critical confirmations that need an explicit answer.",
  stories: [
    { name: "Default", render: Basic },
    { name: "Statuses", render: Statuses },
    { name: "Sizes", render: Sizes },
    { name: "Custom icon", render: CustomIcon },
    { name: "Without icon", render: NoIcon },
  ],
};
