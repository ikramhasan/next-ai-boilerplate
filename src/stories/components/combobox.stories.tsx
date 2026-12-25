import type { StoryFile } from "@/components/storyboard/types";
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";

const ANIMALS = ["Aardvark", "Cat", "Dog", "Kangaroo", "Panda", "Snake"];

const STATES = [
  "Florida",
  "Delaware",
  "California",
  "Texas",
  "New York",
  "Washington",
];

const GROUPED = [
  { value: "Fruits", items: ["Apple", "Banana", "Orange"] },
  { value: "Vegetables", items: ["Carrot", "Broccoli", "Spinach"] },
];

const EMAILS = [
  "alice@example.com",
  "bob@example.com",
  "charlie@example.com",
  "diana@example.com",
  "eve@example.com",
];

function AnimalCombobox({
  id,
  label = "Favorite animal",
  defaultValue,
  disabled,
  invalid,
  showClear,
}: {
  id: string;
  label?: string;
  defaultValue?: string;
  disabled?: boolean;
  invalid?: boolean;
  showClear?: boolean;
}) {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Combobox items={ANIMALS} defaultValue={defaultValue} disabled={disabled}>
        <ComboboxInput
          id={id}
          placeholder="Search animals..."
          disabled={disabled}
          showClear={showClear}
          aria-invalid={invalid || undefined}
          className="w-full"
        />
        <ComboboxContent>
          <ComboboxEmpty>No animals found.</ComboboxEmpty>
          <ComboboxList>
            {(item: string) => (
              <ComboboxItem key={item} value={item}>
                {item}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

function Basic() {
  return <AnimalCombobox id="combobox-default" />;
}

function WithClearButton() {
  return <AnimalCombobox id="combobox-clear" defaultValue="Panda" showClear />;
}

function Disabled() {
  return <AnimalCombobox id="combobox-disabled" defaultValue="Cat" disabled />;
}

function Invalid() {
  return (
    <div className="flex flex-col gap-1">
      <AnimalCombobox id="combobox-invalid" invalid />
      <p className="text-xs text-danger">Pick an animal from the list.</p>
    </div>
  );
}

function WithSections() {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label htmlFor="combobox-groups">Produce</Label>
      <Combobox items={GROUPED}>
        <ComboboxInput
          id="combobox-groups"
          placeholder="Search produce..."
          className="w-full"
        />
        <ComboboxContent>
          <ComboboxEmpty>No produce found.</ComboboxEmpty>
          <ComboboxList>
            {(group: (typeof GROUPED)[number], index: number) => (
              <ComboboxGroup key={group.value} items={group.items}>
                {index > 0 && <ComboboxSeparator />}
                <ComboboxLabel>{group.value}</ComboboxLabel>
                <ComboboxCollection>
                  {(item: string) => (
                    <ComboboxItem key={item} value={item}>
                      {item}
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

function SearchInPopup() {
  return (
    <div className="flex w-64 flex-col gap-1">
      <Label>State to visit</Label>
      <Combobox items={STATES}>
        <ComboboxTrigger
          aria-label="State to visit"
          className="relative flex min-h-9 w-full items-center justify-between rounded-field bg-field py-2 ps-3 pe-2 text-sm text-field-foreground shadow-field outline-none hover:bg-field-hover focus-visible:focus-ring data-placeholder:text-field-placeholder [&>svg]:text-field-placeholder"
        >
          <ComboboxValue placeholder="Select a state" />
        </ComboboxTrigger>
        <ComboboxContent>
          <ComboboxInput showTrigger={false} placeholder="Search..." />
          <ComboboxEmpty>No states found.</ComboboxEmpty>
          <ComboboxList>
            {(item: string) => (
              <ComboboxItem key={item} value={item}>
                {item}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

function Multiple() {
  const anchor = useComboboxAnchor();

  return (
    <div className="flex w-72 flex-col gap-1">
      <Label htmlFor="combobox-multiple">To</Label>
      <Combobox
        items={EMAILS}
        multiple
        defaultValue={["alice@example.com", "bob@example.com"]}
      >
        <ComboboxChips ref={anchor}>
          <ComboboxValue>
            {(values: string[]) => (
              <>
                {values.map((value) => (
                  <ComboboxChip key={value}>{value}</ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id="combobox-multiple"
                  placeholder={values.length > 0 ? "" : "Add recipients"}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>No recipients found.</ComboboxEmpty>
          <ComboboxList>
            {(item: string) => (
              <ComboboxItem key={item} value={item}>
                {item}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A text field that filters a list of options as you type. HeroUI ComboBox and Autocomplete.",
  stories: [
    { name: "Default", render: Basic },
    { name: "With clear button", render: WithClearButton },
    { name: "Disabled", render: Disabled },
    { name: "Invalid", render: Invalid },
    { name: "With sections", render: WithSections },
    { name: "Search in popup", render: SearchInPopup },
    { name: "Multiple", render: Multiple },
  ],
};
