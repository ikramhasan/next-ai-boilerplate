import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { FieldDescription } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

function ControlledTextarea() {
  const [value, setValue] = useState("");
  return (
    <div className="flex w-96 flex-col gap-2">
      <Textarea
        aria-describedby="textarea-controlled-description"
        aria-label="Announcement"
        placeholder="Compose an announcement..."
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <FieldDescription id="textarea-controlled-description">
        Characters: {value.length} / 280
      </FieldDescription>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Primitive multiline text input that accepts standard HTML attributes.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <Textarea
          aria-label="Quick project update"
          className="h-32 w-96"
          placeholder="Share a quick project update..."
        />
      ),
    },
    {
      name: "Variants",
      description:
        "`primary` (default) has a shadow; `secondary` is lower emphasis, for fields on a surface.",
      render: () => (
        <div className="flex w-70 flex-col gap-2">
          <Textarea placeholder="Primary textarea" variant="primary" />
          <Textarea placeholder="Secondary textarea" variant="secondary" />
        </div>
      ),
    },
    {
      name: "In surface",
      render: () => (
        <div className="rounded-3xl bg-surface p-6 shadow-surface">
          <Textarea
            className="min-w-70"
            placeholder="Describe your product"
            variant="secondary"
          />
        </div>
      ),
    },
    {
      name: "Full width",
      layout: "padded",
      render: () => (
        <div className="w-full max-w-100">
          <Textarea placeholder="Full width textarea" />
        </div>
      ),
    },
    {
      name: "Controlled",
      render: ControlledTextarea,
    },
    {
      name: "Rows and resizing",
      render: () => (
        <div className="flex w-96 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="textarea-rows-3">Short feedback</Label>
            <Textarea
              id="textarea-rows-3"
              placeholder="This week's highlights..."
              rows={3}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="textarea-rows-6">Detailed notes</Label>
            <Textarea
              id="textarea-rows-6"
              placeholder="Write out the full meeting notes..."
              rows={6}
            />
          </div>
        </div>
      ),
    },
    {
      name: "States",
      description: "Invalid and disabled.",
      render: () => (
        <div className="flex w-70 flex-col gap-2">
          <Textarea
            aria-invalid
            aria-label="Invalid"
            defaultValue="Too short"
          />
          <Textarea aria-label="Disabled" disabled placeholder="Disabled" />
        </div>
      ),
    },
  ],
};
