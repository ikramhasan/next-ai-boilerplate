import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function ControlledInput() {
  const [value, setValue] = useState("heroui.com");
  return (
    <div className="flex w-80 flex-col gap-2">
      <Input
        aria-label="Domain"
        placeholder="domain"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <span className="px-1 text-sm text-muted-foreground">
        https://{value || "your-domain"}
      </span>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Primitive single-line text input that accepts standard HTML attributes.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <Input
          aria-label="Name"
          className="w-64"
          placeholder="Enter your name"
        />
      ),
    },
    {
      name: "Variants",
      description:
        "`primary` (default) has a shadow; `secondary` is lower emphasis, for fields on a surface.",
      render: () => (
        <div className="flex w-60 flex-col gap-2">
          <Input placeholder="Primary input" variant="primary" />
          <Input placeholder="Secondary input" variant="secondary" />
        </div>
      ),
    },
    {
      name: "In surface",
      render: () => (
        <div className="flex h-45 w-70 items-center justify-center rounded-3xl bg-surface p-4 shadow-surface">
          <Input placeholder="Your name" variant="secondary" />
        </div>
      ),
    },
    {
      name: "Full width",
      layout: "padded",
      render: () => (
        <div className="w-full max-w-100">
          <Input placeholder="Full width input" />
        </div>
      ),
    },
    {
      name: "Input types",
      render: () => (
        <div className="flex w-80 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="input-type-email">Email</Label>
            <Input
              id="input-type-email"
              placeholder="jane@example.com"
              type="email"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="input-type-number">Age</Label>
            <Input
              id="input-type-number"
              min={0}
              placeholder="30"
              type="number"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="input-type-password">Password</Label>
            <Input
              id="input-type-password"
              placeholder="••••••••"
              type="password"
            />
          </div>
        </div>
      ),
    },
    {
      name: "States",
      description: "Invalid, disabled, and read-only.",
      render: () => (
        <div className="flex w-64 flex-col gap-2">
          <Input
            aria-invalid
            aria-label="Invalid"
            defaultValue="not-an-email"
          />
          <Input aria-label="Disabled" disabled placeholder="Disabled" />
          <Input aria-label="Read only" defaultValue="Read only" readOnly />
        </div>
      ),
    },
    {
      name: "Controlled",
      render: ControlledInput,
    },
  ],
};
