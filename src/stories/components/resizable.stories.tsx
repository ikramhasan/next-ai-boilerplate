import { cn } from "cn";
import { type ReactNode, useRef, useState } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";

function Pane({ label, className }: { label: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex h-full items-center justify-center p-4 text-sm font-medium",
        className,
      )}
    >
      {label}
    </div>
  );
}

function Frame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "h-50 w-full overflow-hidden rounded-xl border bg-background",
        className,
      )}
    >
      {children}
    </div>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {children}
    </span>
  );
}

const TYPES = ["line", "drag", "pill", "handle"] as const;

const VARIANTS = [
  ["primary", "Primary: background", "bg-background", "bg-background"],
  ["secondary", "Secondary: surface", "bg-surface", "bg-surface"],
  [
    "tertiary",
    "Tertiary: surface secondary",
    "bg-surface-secondary",
    "bg-surface-secondary",
  ],
] as const;

function CollapsiblePanel() {
  const panelRef = useRef<PanelImperativeHandle>(null);
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex w-full flex-col items-start gap-3">
      <Button
        size="sm"
        variant="tertiary"
        onClick={() => {
          if (panelRef.current?.isCollapsed()) {
            panelRef.current.expand();
          } else {
            panelRef.current?.collapse();
          }
        }}
      >
        {collapsed ? "Expand sidebar" : "Collapse sidebar"}
      </Button>
      <Frame className="h-100">
        <ResizablePanelGroup>
          <ResizablePanel
            panelRef={panelRef}
            collapsible
            collapsedSize="0"
            defaultSize="25"
            minSize="15"
            maxSize="40"
            onResize={(size) => setCollapsed(size.asPercentage === 0)}
          >
            <Pane label="Sidebar" className="bg-surface" />
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel>
            <Pane label="Main content" />
          </ResizablePanel>
        </ResizablePanelGroup>
      </Frame>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Resizable panel groups with line, drag, pill, and floating handles.",
  layout: "padded",
  stories: [
    {
      name: "Default",
      render: () => (
        <Frame className="h-100">
          <ResizablePanelGroup>
            <ResizablePanel defaultSize="18" minSize="10">
              <Pane label="Sidebar" />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel>
              <Pane label="Main content" />
            </ResizablePanel>
          </ResizablePanelGroup>
        </Frame>
      ),
    },
    {
      name: "Vertical",
      render: () => (
        <Frame className="h-100">
          <ResizablePanelGroup orientation="vertical">
            <ResizablePanel defaultSize="40" minSize="20">
              <Pane label="Top" className="bg-surface" />
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel minSize="20">
              <Pane label="Bottom" />
            </ResizablePanel>
          </ResizablePanelGroup>
        </Frame>
      ),
    },
    {
      name: "Handle types",
      description:
        "Line (default), a drag grip, a pill grip, or a floating grip with no line.",
      render: () =>
        TYPES.map((type) => (
          <div key={type} className="flex flex-col gap-2">
            <Caption>{type}</Caption>
            <Frame>
              <ResizablePanelGroup>
                <ResizablePanel defaultSize="50" minSize="20">
                  <Pane label="Left" className="bg-surface" />
                </ResizablePanel>
                <ResizableHandle type={type} />
                <ResizablePanel minSize="20">
                  <Pane label="Right" />
                </ResizablePanel>
              </ResizablePanelGroup>
            </Frame>
          </div>
        )),
    },
    {
      name: "Variants",
      description:
        "Each variant uses the separator token that suits the surface it sits on.",
      render: () =>
        VARIANTS.map(([variant, label, left, right]) => (
          <div key={variant} className="flex flex-col gap-2">
            <Caption>{label}</Caption>
            <Frame className="h-45">
              <ResizablePanelGroup>
                <ResizablePanel defaultSize="50" minSize="20">
                  <Pane label="Left" className={left} />
                </ResizablePanel>
                <ResizableHandle variant={variant} />
                <ResizablePanel minSize="20">
                  <Pane label="Right" className={right} />
                </ResizablePanel>
              </ResizablePanelGroup>
            </Frame>
          </div>
        )),
    },
    {
      name: "With indicator",
      description: "`withHandle` adds a pill grip to a line handle.",
      render: () => (
        <Frame className="h-100">
          <ResizablePanelGroup>
            <ResizablePanel defaultSize="40" minSize="15">
              <Pane label="Left" className="bg-surface" />
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel>
              <Pane label="Right" />
            </ResizablePanel>
          </ResizablePanelGroup>
        </Frame>
      ),
    },
    {
      name: "Nested groups",
      render: () => (
        <Frame className="h-125">
          <ResizablePanelGroup>
            <ResizablePanel defaultSize="25" minSize="15">
              <Pane label="Sidebar" className="bg-surface" />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel>
              <ResizablePanelGroup orientation="vertical">
                <ResizablePanel defaultSize="65" minSize="20">
                  <Pane label="Editor" />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel minSize="15">
                  <Pane label="Terminal" className="bg-surface-secondary" />
                </ResizablePanel>
              </ResizablePanelGroup>
            </ResizablePanel>
          </ResizablePanelGroup>
        </Frame>
      ),
    },
    {
      name: "Collapsible panel",
      description: "Drag past the minimum size, or use the imperative handle.",
      render: CollapsiblePanel,
    },
    {
      name: "Disabled",
      render: () => (
        <Frame>
          <ResizablePanelGroup>
            <ResizablePanel defaultSize="50">
              <Pane label="Left" className="bg-surface" />
            </ResizablePanel>
            <ResizableHandle withHandle disabled />
            <ResizablePanel>
              <Pane label="Right" />
            </ResizablePanel>
          </ResizablePanelGroup>
        </Frame>
      ),
    },
  ],
};
