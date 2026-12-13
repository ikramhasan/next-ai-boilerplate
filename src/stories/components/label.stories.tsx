import type { StoryFile } from "@/components/storyboard/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const stories: StoryFile = {
  description: "An accessible label for a form control.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <div className="flex flex-col gap-1">
          <Label htmlFor="label-basic">Name</Label>
          <Input
            className="w-64"
            id="label-basic"
            placeholder="Enter your name"
            type="text"
          />
        </div>
      ),
    },
    {
      name: "Required",
      render: () => (
        <div className="flex flex-col gap-1">
          <Label htmlFor="label-required" required>
            Email Address
          </Label>
          <Input className="w-64" id="label-required" type="email" />
        </div>
      ),
    },
    {
      name: "Disabled",
      description: "A label dims inside a field marked `data-disabled`.",
      render: () => (
        <div className="flex flex-col gap-1" data-disabled="true">
          <Label htmlFor="label-disabled">Username</Label>
          <Input className="w-64" disabled id="label-disabled" />
        </div>
      ),
    },
    {
      name: "Invalid",
      description: "A label turns danger inside a field marked `data-invalid`.",
      render: () => (
        <div className="flex flex-col gap-1" data-invalid="true">
          <Label htmlFor="label-invalid">Password</Label>
          <Input
            aria-invalid
            className="w-64"
            id="label-invalid"
            type="password"
          />
        </div>
      ),
    },
  ],
};
