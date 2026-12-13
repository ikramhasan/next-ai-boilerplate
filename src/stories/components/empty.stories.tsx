import {
  BellIcon,
  CloudUploadIcon,
  FolderOpenIcon,
  SearchXIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
} from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

const SIZES = [
  ["sm", "sm"],
  ["md", "default"],
  ["lg", "lg"],
] as const;

function NoProjects({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const buttonSize = SIZES.find(([s]) => s === size)?.[1] ?? "default";
  return (
    <Empty size={size}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderOpenIcon />
        </EmptyMedia>
        <EmptyTitle>No Projects Yet</EmptyTitle>
        <EmptyDescription>
          You haven't created any projects yet. Get started by creating your
          first project.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row gap-2">
        <Button size={buttonSize}>Create Project</Button>
        <Button size={buttonSize} variant="outline">
          Import Project
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export const stories: StoryFile = {
  description:
    "An empty state with an icon, title, description and actions to guide the user.",
  stories: [
    {
      name: "Default",
      render: () => (
        <div className="w-[420px]">
          <NoProjects />
        </div>
      ),
    },
    {
      name: "Outline",
      render: () => (
        <div className="w-[420px]">
          <Empty className="rounded-2xl border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CloudUploadIcon />
              </EmptyMedia>
              <EmptyTitle>Cloud Storage Empty</EmptyTitle>
              <EmptyDescription>
                Upload files to your cloud storage to access them anywhere.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" variant="outline">
                Upload Files
              </Button>
            </EmptyContent>
          </Empty>
        </div>
      ),
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex flex-wrap items-start justify-center gap-4">
          {SIZES.map(([size]) => (
            <div
              key={size}
              className="w-[300px] rounded-2xl border border-dashed border-border"
            >
              <NoProjects size={size} />
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Minimal",
      render: () => (
        <div className="w-[420px]">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Nothing here yet</EmptyTitle>
              <EmptyDescription>
                Content will appear here once it becomes available.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      ),
    },
    {
      name: "With avatar",
      render: () => (
        <div className="w-[420px]">
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <Avatar size="lg">
                  <AvatarFallback>JD</AvatarFallback>
                  <AvatarBadge className="bg-danger" />
                </Avatar>
              </EmptyMedia>
              <EmptyTitle>User Offline</EmptyTitle>
              <EmptyDescription>
                This user is currently offline. You can leave a message to
                notify them or try again later.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary">Leave Message</Button>
            </EmptyContent>
          </Empty>
        </div>
      ),
    },
    {
      name: "With avatar group",
      render: () => (
        <div className="w-[420px]">
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <AvatarGroup>
                  <Avatar>
                    <AvatarFallback>KM</AvatarFallback>
                  </Avatar>
                  <Avatar>
                    <AvatarFallback>JS</AvatarFallback>
                  </Avatar>
                  <Avatar>
                    <AvatarFallback>SJ</AvatarFallback>
                  </Avatar>
                </AvatarGroup>
              </EmptyMedia>
              <EmptyTitle>No Team Members</EmptyTitle>
              <EmptyDescription>
                Invite your team to collaborate on this project.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm">Invite Members</Button>
            </EmptyContent>
          </Empty>
        </div>
      ),
    },
    {
      name: "With background",
      render: () => (
        <div className="w-[420px]">
          <Empty className="rounded-2xl bg-surface-secondary">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="border bg-surface-tertiary">
                <BellIcon />
              </EmptyMedia>
              <EmptyTitle>No Notifications</EmptyTitle>
              <EmptyDescription className="max-w-xs text-pretty">
                You're all caught up. New notifications will appear here.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline">Refresh</Button>
            </EmptyContent>
          </Empty>
        </div>
      ),
    },
    {
      name: "Full height",
      render: () => (
        <div className="flex h-[400px] w-[500px] max-w-full items-center justify-center rounded-2xl border border-dashed border-border">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchXIcon />
              </EmptyMedia>
              <EmptyTitle>No Results Found</EmptyTitle>
              <EmptyDescription className="max-w-xs text-pretty">
                We couldn't find anything matching your search. Try adjusting
                your filters.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" variant="outline">
                Clear Filters
              </Button>
            </EmptyContent>
          </Empty>
        </div>
      ),
    },
  ],
};
