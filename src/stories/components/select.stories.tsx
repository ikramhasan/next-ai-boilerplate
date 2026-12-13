import { Fragment } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const STATES = [
  { value: "florida", label: "Florida" },
  { value: "delaware", label: "Delaware" },
  { value: "california", label: "California" },
  { value: "texas", label: "Texas" },
  { value: "new-york", label: "New York" },
  { value: "washington", label: "Washington" },
];

const ANIMALS = [
  { value: "dog", label: "Dog" },
  { value: "cat", label: "Cat" },
  { value: "bird", label: "Bird" },
  { value: "kangaroo", label: "Kangaroo", disabled: true },
  { value: "elephant", label: "Elephant" },
  { value: "tiger", label: "Tiger", disabled: true },
];

const COUNTRIES = {
  "North America": [
    { value: "us", label: "United States" },
    { value: "ca", label: "Canada" },
    { value: "mx", label: "Mexico" },
  ],
  Europe: [
    { value: "uk", label: "United Kingdom" },
    { value: "fr", label: "France" },
    { value: "de", label: "Germany" },
    { value: "es", label: "Spain" },
    { value: "it", label: "Italy" },
  ],
};

const ALL_COUNTRIES = Object.values(COUNTRIES).flat();

function StateSelect({
  id,
  label = "State",
  defaultValue,
  disabled,
  invalid,
  size,
}: {
  id: string;
  label?: string;
  defaultValue?: string;
  disabled?: boolean;
  invalid?: boolean;
  size?: "sm" | "default";
}) {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Select items={STATES} defaultValue={defaultValue} disabled={disabled}>
        <SelectTrigger
          id={id}
          size={size}
          aria-invalid={invalid || undefined}
          className="w-full"
        >
          <SelectValue placeholder="Select one" />
        </SelectTrigger>
        <SelectContent>
          {STATES.map((state) => (
            <SelectItem key={state.value} value={state.value}>
              {state.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Basic() {
  return <StateSelect id="select-default" />;
}

function Sizes() {
  return (
    <>
      <StateSelect id="select-size-sm" label="Small" size="sm" />
      <StateSelect id="select-size-md" label="Default" />
    </>
  );
}

function Disabled() {
  return (
    <StateSelect
      id="select-disabled"
      defaultValue="california"
      disabled
      label="State"
    />
  );
}

function Invalid() {
  return (
    <div className="flex w-64 flex-col gap-1" data-invalid="true">
      <StateSelect id="select-invalid" invalid />
      <p className="text-xs text-danger">Please select a state.</p>
    </div>
  );
}

function WithDisabledOptions() {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label htmlFor="select-animals">Animal</Label>
      <Select items={ANIMALS}>
        <SelectTrigger id="select-animals" className="w-full">
          <SelectValue placeholder="Select an animal" />
        </SelectTrigger>
        <SelectContent>
          {ANIMALS.map((animal) => (
            <SelectItem
              key={animal.value}
              value={animal.value}
              disabled={animal.disabled}
            >
              {animal.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function WithSections() {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label htmlFor="select-country">Country</Label>
      <Select items={ALL_COUNTRIES}>
        <SelectTrigger id="select-country" className="w-full">
          <SelectValue placeholder="Select a country" />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(COUNTRIES).map(([region, countries], index) => (
            <Fragment key={region}>
              {index > 0 && <SelectSeparator />}
              <SelectGroup>
                <SelectLabel>{region}</SelectLabel>
                {countries.map((country) => (
                  <SelectItem key={country.value} value={country.value}>
                    {country.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </Fragment>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Multiple() {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label htmlFor="select-multiple">Countries</Label>
      <Select items={ALL_COUNTRIES} multiple defaultValue={["us", "fr"]}>
        <SelectTrigger id="select-multiple" className="w-full">
          <SelectValue placeholder="Select countries">
            {(value: string[]) =>
              value.length === 0
                ? "Select countries"
                : value
                    .map(
                      (v) =>
                        ALL_COUNTRIES.find((country) => country.value === v)
                          ?.label ?? v,
                    )
                    .join(", ")
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {ALL_COUNTRIES.map((country) => (
            <SelectItem key={country.value} value={country.value}>
              {country.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Pick one or more options from a list in a popup. HeroUI Select with ListBox.",
  stories: [
    { name: "Default", render: Basic },
    { name: "Sizes", render: Sizes },
    { name: "Disabled", render: Disabled },
    { name: "Invalid", render: Invalid },
    { name: "With disabled options", render: WithDisabledOptions },
    { name: "With sections", render: WithSections },
    { name: "Multiple", render: Multiple },
  ],
};
