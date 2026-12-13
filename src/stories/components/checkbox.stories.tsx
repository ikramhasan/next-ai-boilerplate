import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Checkbox, CheckboxGroup } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Label } from "@/components/ui/label";

const INTERESTS = [
  { value: "coding", label: "Coding", description: "Love building software" },
  {
    value: "design",
    label: "Design",
    description: "Enjoy creating beautiful interfaces",
  },
  {
    value: "writing",
    label: "Writing",
    description: "Passionate about content creation",
  },
];

const ALL_INTERESTS = INTERESTS.map((item) => item.value);

function ControlledCheckbox() {
  const [checked, setChecked] = useState(true);
  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal">
        <Checkbox
          id="controlled-email"
          checked={checked}
          onCheckedChange={setChecked}
        />
        <FieldLabel htmlFor="controlled-email">Email notifications</FieldLabel>
      </Field>
      <p className="text-sm text-muted-foreground">
        Status:{" "}
        <span className="font-medium">{checked ? "Enabled" : "Disabled"}</span>
      </p>
    </div>
  );
}

function IndeterminateCheckbox() {
  const [indeterminate, setIndeterminate] = useState(true);
  const [checked, setChecked] = useState(false);
  return (
    <Field orientation="horizontal">
      <Checkbox
        id="select-all"
        indeterminate={indeterminate}
        checked={checked}
        onCheckedChange={(next) => {
          setChecked(next);
          setIndeterminate(false);
        }}
      />
      <FieldContent>
        <FieldLabel htmlFor="select-all">Select all</FieldLabel>
        <FieldDescription>
          Shows indeterminate state (dash icon)
        </FieldDescription>
      </FieldContent>
    </Field>
  );
}

function InterestRows({ idPrefix }: { idPrefix: string }) {
  return INTERESTS.map((item) => (
    <Field key={item.value} orientation="horizontal">
      <Checkbox id={`${idPrefix}-${item.value}`} name={item.value} />
      <FieldContent>
        <FieldLabel htmlFor={`${idPrefix}-${item.value}`}>
          {item.label}
        </FieldLabel>
        <FieldDescription>{item.description}</FieldDescription>
      </FieldContent>
    </Field>
  ));
}

function GroupIndeterminate() {
  const [value, setValue] = useState(["coding"]);
  return (
    <CheckboxGroup
      value={value}
      onValueChange={setValue}
      allValues={ALL_INTERESTS}
    >
      <Field orientation="horizontal">
        <Checkbox id="interests-all" parent />
        <FieldLabel htmlFor="interests-all">Select all</FieldLabel>
      </Field>
      <div className="ms-6 flex flex-col">
        {INTERESTS.map((item) => (
          <Field key={item.value} orientation="horizontal" className="mt-4">
            <Checkbox id={`parent-${item.value}`} value={item.value} />
            <FieldLabel htmlFor={`parent-${item.value}`}>
              {item.label}
            </FieldLabel>
          </Field>
        ))}
      </div>
    </CheckboxGroup>
  );
}

function GroupControlled() {
  const [value, setValue] = useState(["coding", "design"]);
  return (
    <CheckboxGroup
      aria-labelledby="skills-label"
      value={value}
      onValueChange={setValue}
      className="min-w-80"
    >
      <Label id="skills-label">Your skills</Label>
      {INTERESTS.map((item) => (
        <Field key={item.value} orientation="horizontal">
          <Checkbox id={`skills-${item.value}`} value={item.value} />
          <FieldLabel htmlFor={`skills-${item.value}`}>{item.label}</FieldLabel>
        </Field>
      ))}
      <p className="my-4 text-sm font-medium text-muted-foreground">
        Selected: {value.join(", ") || "None"}
      </p>
    </CheckboxGroup>
  );
}

function GroupValidation() {
  const [value, setValue] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const invalid = submitted && value.length === 0;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
      }}
    >
      <CheckboxGroup
        aria-labelledby="preferences-label"
        value={value}
        onValueChange={setValue}
      >
        <Label id="preferences-label" required>
          Preferences
        </Label>
        {[
          ["email", "Email notifications"],
          ["sms", "SMS notifications"],
          ["push", "Push notifications"],
        ].map(([id, label]) => (
          <Field key={id} orientation="horizontal">
            <Checkbox
              id={`pref-${id}`}
              value={id}
              aria-invalid={invalid || undefined}
            />
            <FieldLabel htmlFor={`pref-${id}`}>{label}</FieldLabel>
          </Field>
        ))}
        {invalid && (
          <FieldError className="mt-4 px-0">
            Please select at least one notification method.
          </FieldError>
        )}
      </CheckboxGroup>
      <Button type="submit" className="self-start">
        Submit
      </Button>
    </form>
  );
}

export const stories: StoryFile = {
  description:
    "Checkboxes allow users to select multiple items from a list of individual items, or to mark one individual item as selected.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="basic-terms" name="basic-terms" />
          <FieldLabel htmlFor="basic-terms">
            Accept terms and conditions
          </FieldLabel>
        </Field>
      ),
    },
    {
      name: "Variants",
      description:
        "`default` (HeroUI primary) for most cases, `secondary` for lower emphasis on surfaces.",
      render: () => (
        <div className="flex flex-col gap-4">
          {(
            [
              [
                "default",
                "Primary checkbox",
                "Standard styling with default background",
              ],
              [
                "secondary",
                "Secondary checkbox",
                "Lower emphasis variant for use in surfaces",
              ],
            ] as const
          ).map(([variant, label, description]) => (
            <div key={variant} className="flex flex-col gap-2">
              <p className="text-sm font-medium text-muted-foreground">
                {variant === "default" ? "Primary" : "Secondary"} variant
              </p>
              <Field orientation="horizontal">
                <Checkbox id={`variant-${variant}`} variant={variant} />
                <FieldContent>
                  <FieldLabel htmlFor={`variant-${variant}`}>
                    {label}
                  </FieldLabel>
                  <FieldDescription>{description}</FieldDescription>
                </FieldContent>
              </Field>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Full rounded",
      render: () => (
        <div className="flex flex-col gap-6">
          <p className="text-sm font-medium text-muted-foreground">
            Rounded checkboxes
          </p>
          {(
            [
              [
                "small",
                "Small size",
                "size-3 [&_[data-slot=checkbox-indicator-checkmark]]:size-2",
              ],
              ["default", "Default size", "size-4"],
              ["large", "Large size", "size-5"],
              [
                "xl",
                "Extra large size",
                "size-6 [&_[data-slot=checkbox-indicator-checkmark]]:size-4",
              ],
            ] as const
          ).map(([id, label, size]) => (
            <Field key={id} orientation="horizontal">
              <Checkbox
                id={`rounded-${id}`}
                className={`${size} rounded-full`}
              />
              <FieldLabel htmlFor={`rounded-${id}`}>{label}</FieldLabel>
            </Field>
          ))}
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <Field orientation="horizontal" data-disabled="true">
          <Checkbox id="disabled-feature" disabled />
          <FieldContent>
            <FieldLabel htmlFor="disabled-feature">Premium Feature</FieldLabel>
            <FieldDescription>This feature is coming soon</FieldDescription>
          </FieldContent>
        </Field>
      ),
    },
    {
      name: "External label",
      render: () => (
        <div className="flex items-center gap-3">
          <Checkbox id="label-marketing" />
          <Label htmlFor="label-marketing">Send me marketing emails</Label>
        </div>
      ),
    },
    {
      name: "With description",
      render: () => (
        <Field orientation="horizontal">
          <Checkbox id="description-notifications" />
          <FieldContent>
            <FieldLabel htmlFor="description-notifications">
              Email notifications
            </FieldLabel>
            <FieldDescription>
              Get notified when someone mentions you in a comment
            </FieldDescription>
          </FieldContent>
        </Field>
      ),
    },
    {
      name: "Default selected",
      render: () => (
        <Field orientation="horizontal">
          <Checkbox id="default-notifications" defaultChecked />
          <FieldLabel htmlFor="default-notifications">
            Enable email notifications
          </FieldLabel>
        </Field>
      ),
    },
    {
      name: "Invalid",
      render: () => (
        <div className="flex flex-col gap-6">
          <Field orientation="horizontal">
            <Checkbox id="agreement" aria-invalid required />
            <FieldContent>
              <FieldLabel htmlFor="agreement">I agree to the terms</FieldLabel>
              <FieldError className="px-0 text-muted-foreground">
                You must accept the terms to continue
              </FieldError>
            </FieldContent>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="agreement-checked" aria-invalid defaultChecked />
            <FieldLabel htmlFor="agreement-checked">
              Invalid and selected
            </FieldLabel>
          </Field>
        </div>
      ),
    },
    { name: "Controlled", render: ControlledCheckbox },
    { name: "Indeterminate", render: IndeterminateCheckbox },
    {
      name: "Group",
      description: "A CheckboxGroup with a label and a description.",
      render: () => (
        <CheckboxGroup aria-labelledby="interests-label" className="max-w-sm">
          <Label id="interests-label">Select your interests</Label>
          <FieldDescription>Choose all that apply</FieldDescription>
          <InterestRows idPrefix="group" />
        </CheckboxGroup>
      ),
    },
    {
      name: "Group in surface",
      description: "Use the `secondary` variant on surface backgrounds.",
      layout: "padded",
      render: () => (
        <div className="w-full rounded-3xl bg-surface p-6 shadow-surface">
          <CheckboxGroup aria-labelledby="surface-label">
            <Label id="surface-label">Select your interests</Label>
            <FieldDescription>Choose all that apply</FieldDescription>
            {INTERESTS.map((item) => (
              <Field key={item.value} orientation="horizontal">
                <Checkbox
                  id={`surface-${item.value}`}
                  value={item.value}
                  variant="secondary"
                />
                <FieldContent>
                  <FieldLabel htmlFor={`surface-${item.value}`}>
                    {item.label}
                  </FieldLabel>
                  <FieldDescription>{item.description}</FieldDescription>
                </FieldContent>
              </Field>
            ))}
          </CheckboxGroup>
        </div>
      ),
    },
    {
      name: "Group disabled",
      render: () => (
        <CheckboxGroup aria-labelledby="features-label" disabled>
          <Label id="features-label" className="status-disabled">
            Features
          </Label>
          <FieldDescription className="opacity-50">
            Feature selection is temporarily disabled
          </FieldDescription>
          {["Feature 1", "Feature 2"].map((label, index) => (
            <Field key={label} orientation="horizontal" data-disabled="true">
              <Checkbox id={`feature-${index}`} value={label} />
              <FieldContent>
                <FieldLabel htmlFor={`feature-${index}`}>{label}</FieldLabel>
                <FieldDescription>This feature is coming soon</FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </CheckboxGroup>
      ),
    },
    { name: "Group indeterminate", render: GroupIndeterminate },
    { name: "Group controlled", render: GroupControlled },
    { name: "Group validation", render: GroupValidation },
  ],
};
