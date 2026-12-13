import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress";

const SIZES = [
  ["sm", "Small", 40],
  ["default", "Medium", 60],
  ["lg", "Large", 80],
] as const;

const COLORS = [
  ["default", "Default"],
  ["primary", "Accent"],
  ["success", "Success"],
  ["warning", "Warning"],
  ["danger", "Danger"],
] as const;

function AnimatedProgress() {
  const [value, setValue] = useState(20);
  return (
    <div className="flex w-64 flex-col gap-4">
      <Progress value={value}>
        <ProgressLabel>Uploading</ProgressLabel>
        <ProgressValue />
      </Progress>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => setValue((v) => Math.max(0, v - 20))}
        >
          −20
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => setValue((v) => Math.min(100, v + 20))}
        >
          +20
        </Button>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A progress bar (HeroUI ProgressBar, and Meter for static quantities) shows how far a task has come.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <Progress value={60} className="w-64">
          <ProgressLabel>Loading</ProgressLabel>
          <ProgressValue />
        </Progress>
      ),
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex w-64 flex-col gap-6">
          {SIZES.map(([size, label, value]) => (
            <Progress key={size} size={size} value={value}>
              <ProgressLabel>{label}</ProgressLabel>
              <ProgressValue />
            </Progress>
          ))}
        </div>
      ),
    },
    {
      name: "Colors",
      render: () => (
        <div className="flex w-64 flex-col gap-6">
          {COLORS.map(([color, label]) => (
            <Progress key={color} color={color} value={50}>
              <ProgressLabel>{label}</ProgressLabel>
              <ProgressValue />
            </Progress>
          ))}
        </div>
      ),
    },
    {
      name: "Without label",
      render: () => (
        <Progress aria-label="Loading progress" className="w-64" value={45} />
      ),
    },
    {
      name: "Indeterminate",
      description: "Pass `value={null}`: a 40% bar sweeps across every 1.5s.",
      render: () => (
        <Progress value={null} className="w-64">
          <ProgressLabel>Loading...</ProgressLabel>
        </Progress>
      ),
    },
    {
      name: "Custom value scale",
      render: () => (
        <div className="flex w-64 flex-col gap-6">
          <Progress
            value={750}
            min={0}
            max={1000}
            format={{ style: "currency", currency: "USD" }}
          >
            <ProgressLabel>Revenue</ProgressLabel>
            <ProgressValue />
          </Progress>
          <Progress
            value={12}
            max={26.2}
            format={{ style: "unit", unit: "mile" }}
            color="success"
          >
            <ProgressLabel>Distance</ProgressLabel>
            <ProgressValue />
          </Progress>
        </div>
      ),
    },
    {
      name: "Meter",
      description:
        "HeroUI Meter shares the ProgressBar look: use Progress for a static quantity.",
      render: () => (
        <div className="flex w-64 flex-col gap-6">
          <Progress value={72} color="warning">
            <ProgressLabel>Storage</ProgressLabel>
            <ProgressValue />
          </Progress>
          <Progress value={94} color="danger" size="sm">
            <ProgressLabel>CPU</ProgressLabel>
            <ProgressValue />
          </Progress>
        </div>
      ),
    },
    {
      name: "Animated",
      description: "The fill eases its width over 300ms.",
      render: AnimatedProgress,
    },
  ],
};
