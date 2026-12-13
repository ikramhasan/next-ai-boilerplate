import type { StoryFile } from "@/components/storyboard/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const BASIC = [
  ["overview", "Overview", "View your project overview and recent activity."],
  [
    "analytics",
    "Analytics",
    "Track your metrics and analyze performance data.",
  ],
  ["reports", "Reports", "Generate and download detailed reports."],
] as const;

const SETTINGS = [
  [
    "account",
    "Account",
    "Account Settings",
    "Manage your account information and preferences.",
  ],
  [
    "security",
    "Security",
    "Security Settings",
    "Configure two-factor authentication and password settings.",
  ],
  [
    "notifications",
    "Notifications",
    "Notification Preferences",
    "Choose how and when you want to receive notifications.",
  ],
  [
    "billing",
    "Billing",
    "Billing Information",
    "View and manage your subscription and payment methods.",
  ],
] as const;

function BasicTabs({ variant }: { variant?: "default" | "line" }) {
  return (
    <Tabs defaultValue="overview" className="w-full max-w-md">
      <TabsList variant={variant} aria-label="Options">
        {BASIC.map(([value, label]) => (
          <TabsTrigger key={value} value={value}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {BASIC.map(([value, , text]) => (
        <TabsContent key={value} value={value} className="pt-4">
          <p>{text}</p>
        </TabsContent>
      ))}
    </Tabs>
  );
}

function VerticalTabs({
  variant,
  align,
}: {
  variant?: "default" | "line";
  align?: "start";
}) {
  return (
    <Tabs
      defaultValue="account"
      orientation="vertical"
      className="w-full max-w-lg"
    >
      <TabsList variant={variant} aria-label="Vertical tabs">
        {SETTINGS.map(([value, label]) => (
          <TabsTrigger
            key={value}
            value={value}
            className={align === "start" ? "justify-start text-start" : ""}
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {SETTINGS.map(([value, , title, text]) => (
        <TabsContent key={value} value={value} className="px-4">
          <h3 className="mb-2 font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">{text}</p>
        </TabsContent>
      ))}
    </Tabs>
  );
}

export const stories: StoryFile = {
  description:
    "Tabs organize content into multiple sections and allow users to navigate between them.",
  stories: [
    {
      name: "Basic",
      render: () => <BasicTabs />,
    },
    {
      name: "Vertical",
      render: () => <VerticalTabs />,
    },
    {
      name: "Disabled tab",
      render: () => (
        <Tabs defaultValue="active" className="w-full max-w-md">
          <TabsList aria-label="Tabs with disabled">
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="disabled" disabled>
              Disabled
            </TabsTrigger>
            <TabsTrigger value="available">Available</TabsTrigger>
          </TabsList>
          <TabsContent value="active" className="pt-4">
            <p>This tab is active and can be selected.</p>
          </TabsContent>
          <TabsContent value="disabled" className="pt-4">
            <p>This content cannot be accessed.</p>
          </TabsContent>
          <TabsContent value="available" className="pt-4">
            <p>This tab is also available for selection.</p>
          </TabsContent>
        </Tabs>
      ),
    },
    {
      name: "Secondary variant",
      description: "The `line` variant is HeroUI's secondary variant.",
      render: () => <BasicTabs variant="line" />,
    },
    {
      name: "Secondary variant vertical",
      render: () => <VerticalTabs variant="line" />,
    },
    {
      name: "Alignment",
      description: "Align tab content to the start with `justify-start`.",
      render: () => <VerticalTabs variant="line" align="start" />,
    },
    {
      name: "Fit width",
      description: "Without a width on the root, the track hugs its tabs.",
      render: () => (
        <Tabs defaultValue="web">
          <TabsList aria-label="Platform">
            <TabsTrigger value="web">Web</TabsTrigger>
            <TabsTrigger value="native">Native</TabsTrigger>
          </TabsList>
        </Tabs>
      ),
    },
  ],
};
