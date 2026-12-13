import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Slider, SliderLabel, SliderValue } from "@/components/ui/slider";

const USD: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };

function ControlledSlider() {
  const [value, setValue] = useState(25);
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <Slider
        value={value}
        onValueChange={(next) => {
          if (typeof next === "number") {
            setValue(next);
          }
        }}
      >
        <SliderLabel>Volume</SliderLabel>
        <SliderValue />
      </Slider>
      <p className="text-sm text-muted-foreground">Current value: {value}</p>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A slider lets users select a single value or a range from a continuous or stepped set.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <Slider className="max-w-xs" defaultValue={30}>
          <SliderLabel>Volume</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Steps",
      description: "A dot at every step.",
      render: () => (
        <Slider className="max-w-xs" defaultValue={40} step={10} steps>
          <SliderLabel>Volume</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Marks",
      description: "Labels at chosen values; filled marks turn foreground.",
      render: () => (
        <Slider
          className="max-w-xs"
          defaultValue={40}
          marks={[
            { value: 0, label: "Off" },
            { value: 20, label: "Quiet" },
            { value: 60, label: "Loud" },
            { value: 100, label: "Max" },
          ]}
        >
          <SliderLabel>Volume</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Steps and marks",
      render: () => (
        <Slider
          className="max-w-xs"
          defaultValue={0.4}
          max={1}
          step={0.1}
          steps
          marks={[0, 0.5, 1]}
        >
          <SliderLabel>Volume</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Range with steps and marks",
      render: () => (
        <Slider
          className="max-w-xs"
          defaultValue={[0.2, 0.8]}
          max={1}
          step={0.1}
          steps
          marks={[0, 0.5, 1]}
        >
          <SliderLabel>Range</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Vertical steps and marks",
      render: () => (
        <div className="flex h-64 items-center justify-center">
          <Slider
            defaultValue={0.4}
            max={1}
            orientation="vertical"
            step={0.1}
            steps
            marks={[0, 0.5, 1]}
          >
            <SliderLabel>Volume</SliderLabel>
            <SliderValue />
          </Slider>
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <Slider className="max-w-xs" defaultValue={30} disabled>
          <SliderLabel>Volume</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Vertical",
      render: () => (
        <div className="flex h-64 items-center justify-center">
          <Slider defaultValue={30} orientation="vertical">
            <SliderLabel>Volume</SliderLabel>
            <SliderValue />
          </Slider>
        </div>
      ),
    },
    {
      name: "Range",
      render: () => (
        <Slider
          className="max-w-xs"
          defaultValue={[100, 500]}
          format={USD}
          max={1000}
          step={50}
        >
          <SliderLabel>Price Range</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    { name: "Controlled", render: ControlledSlider },
    {
      name: "Custom value formatting",
      render: () => (
        <Slider className="max-w-xs" defaultValue={60} format={USD}>
          <SliderLabel>Price</SliderLabel>
          <SliderValue />
        </Slider>
      ),
    },
    {
      name: "Custom output",
      render: () => (
        <Slider className="max-w-xs" defaultValue={[25, 75]}>
          <SliderLabel>Range</SliderLabel>
          <SliderValue>{(formatted) => formatted.join(" – ")}</SliderValue>
        </Slider>
      ),
    },
    {
      name: "Without label",
      render: () => (
        <Slider className="max-w-xs" defaultValue={50}>
          <SliderLabel className="sr-only">Volume</SliderLabel>
        </Slider>
      ),
    },
  ],
};
