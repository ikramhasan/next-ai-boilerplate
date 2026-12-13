import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

function Captioned({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2">
      {children}
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

export const stories: StoryFile = {
  description: "An animated indicator for loading states.",
  stories: [
    {
      name: "Usage",
      render: () => <Spinner />,
    },
    {
      name: "Colors",
      render: () => (
        <div className="flex items-center gap-8">
          <Captioned label="Current">
            <Spinner color="current" />
          </Captioned>
          <Captioned label="Accent">
            <Spinner color="accent" />
          </Captioned>
          <Captioned label="Success">
            <Spinner color="success" />
          </Captioned>
          <Captioned label="Warning">
            <Spinner color="warning" />
          </Captioned>
          <Captioned label="Danger">
            <Spinner color="danger" />
          </Captioned>
        </div>
      ),
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex items-center gap-8">
          <Captioned label="Small">
            <Spinner size="sm" />
          </Captioned>
          <Captioned label="Medium">
            <Spinner size="md" />
          </Captioned>
          <Captioned label="Large">
            <Spinner size="lg" />
          </Captioned>
          <Captioned label="Extra Large">
            <Spinner size="xl" />
          </Captioned>
        </div>
      ),
    },
    {
      name: "Speed",
      render: () => (
        <div className="flex items-center gap-8">
          <Captioned label="Slow">
            <Spinner className="animate-[spin_1.5s_linear_infinite] motion-reduce:animate-none" />
          </Captioned>
          <Captioned label="Default">
            <Spinner />
          </Captioned>
          <Captioned label="Fast">
            <Spinner className="animate-[spin_0.4s_linear_infinite] motion-reduce:animate-none" />
          </Captioned>
        </div>
      ),
    },
    {
      name: "In a button",
      description:
        "Without `size` or `color`, a spinner takes the button's icon size and text color.",
      render: () => (
        <>
          <Button disabled>
            <Spinner />
            Uploading...
          </Button>
          <Button variant="secondary" disabled>
            <Spinner />
            Saving
          </Button>
          <Button variant="tertiary" size="icon" disabled aria-label="Loading">
            <Spinner />
          </Button>
        </>
      ),
    },
  ],
};
