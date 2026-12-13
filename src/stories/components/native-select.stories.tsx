import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";

function StatusOptions() {
  return (
    <>
      <NativeSelectOption value="">Select status</NativeSelectOption>
      <NativeSelectOption value="todo">Todo</NativeSelectOption>
      <NativeSelectOption value="in-progress">In Progress</NativeSelectOption>
      <NativeSelectOption value="done">Done</NativeSelectOption>
      <NativeSelectOption value="cancelled">Cancelled</NativeSelectOption>
    </>
  );
}

function ControlledSelect() {
  const [value, setValue] = useState("california");
  return (
    <div className="flex w-55 flex-col gap-2">
      <Field>
        <FieldLabel htmlFor="ns-controlled">State (controlled)</FieldLabel>
        <NativeSelect
          id="ns-controlled"
          name="state"
          onChange={(event) => setValue(event.target.value)}
          value={value}
        >
          <NativeSelectOption value="">Select a state</NativeSelectOption>
          <NativeSelectOption value="california">California</NativeSelectOption>
          <NativeSelectOption value="texas">Texas</NativeSelectOption>
          <NativeSelectOption value="florida">Florida</NativeSelectOption>
          <NativeSelectOption value="new-york">New York</NativeSelectOption>
          <NativeSelectOption value="illinois">Illinois</NativeSelectOption>
        </NativeSelect>
      </Field>
      <p className="text-sm text-muted-foreground">
        Selected: {value || "none"}
      </p>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A styled native <select> that shares the field look of Input (HeroUI Pro).",
  stories: [
    {
      name: "Default",
      render: () => (
        <div className="w-full max-w-55">
          <NativeSelect aria-label="Status" className="w-full">
            <StatusOptions />
          </NativeSelect>
        </div>
      ),
    },
    {
      name: "Form example",
      render: () => (
        <form
          className="flex w-75 flex-col gap-4"
          onSubmit={(event) => event.preventDefault()}
        >
          <Field>
            <FieldLabel htmlFor="ns-form-country">Country</FieldLabel>
            <NativeSelect id="ns-form-country" name="country" required>
              <NativeSelectOption value="">Select a country</NativeSelectOption>
              <NativeSelectOptGroup label="North America">
                <NativeSelectOption value="us">
                  United States
                </NativeSelectOption>
                <NativeSelectOption value="ca">Canada</NativeSelectOption>
                <NativeSelectOption value="mx">Mexico</NativeSelectOption>
              </NativeSelectOptGroup>
              <NativeSelectOptGroup label="Europe">
                <NativeSelectOption value="uk">
                  United Kingdom
                </NativeSelectOption>
                <NativeSelectOption value="fr">France</NativeSelectOption>
                <NativeSelectOption value="de">Germany</NativeSelectOption>
              </NativeSelectOptGroup>
              <NativeSelectOptGroup label="Asia">
                <NativeSelectOption value="jp">Japan</NativeSelectOption>
                <NativeSelectOption value="kr">South Korea</NativeSelectOption>
                <NativeSelectOption value="in">India</NativeSelectOption>
              </NativeSelectOptGroup>
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="ns-form-role">Role</FieldLabel>
            <NativeSelect
              aria-describedby="ns-form-role-description"
              id="ns-form-role"
              name="role"
              required
            >
              <NativeSelectOption value="">Select a role</NativeSelectOption>
              <NativeSelectOption value="admin">Admin</NativeSelectOption>
              <NativeSelectOption value="editor">Editor</NativeSelectOption>
              <NativeSelectOption value="viewer">Viewer</NativeSelectOption>
            </NativeSelect>
            <FieldDescription id="ns-form-role-description">
              Choose the user&apos;s permission level
            </FieldDescription>
          </Field>
          <Button size="lg" type="submit">
            Submit
          </Button>
        </form>
      ),
    },
    {
      name: "With label",
      render: () => (
        <Field className="w-55">
          <FieldLabel htmlFor="ns-label">Status</FieldLabel>
          <NativeSelect id="ns-label" name="status">
            <StatusOptions />
          </NativeSelect>
        </Field>
      ),
    },
    {
      name: "With description",
      render: () => (
        <Field className="w-55">
          <FieldLabel htmlFor="ns-description">Status</FieldLabel>
          <NativeSelect
            aria-describedby="ns-description-text"
            id="ns-description"
            name="status"
          >
            <StatusOptions />
          </NativeSelect>
          <FieldDescription id="ns-description-text">
            Choose the current task status
          </FieldDescription>
        </Field>
      ),
    },
    {
      name: "Variants",
      description:
        "`primary` (default) has a shadow; `secondary` is lower emphasis, for fields on a surface.",
      render: () => (
        <div className="flex flex-wrap items-start gap-6">
          <div className="flex w-55 flex-col gap-2">
            <span className="text-xs text-muted-foreground">primary</span>
            <NativeSelect aria-label="Status" className="w-full">
              <StatusOptions />
            </NativeSelect>
          </div>
          <div className="flex w-55 flex-col gap-2">
            <span className="text-xs text-muted-foreground">secondary</span>
            <NativeSelect
              aria-label="Status"
              className="w-full"
              variant="secondary"
            >
              <StatusOptions />
            </NativeSelect>
          </div>
        </div>
      ),
    },
    {
      name: "Sizes",
      description: "`sm` is a 32px control for dense layouts.",
      render: () => (
        <div className="flex items-start gap-4">
          <NativeSelect aria-label="Status, small" className="w-44" size="sm">
            <StatusOptions />
          </NativeSelect>
          <NativeSelect aria-label="Status" className="w-44">
            <StatusOptions />
          </NativeSelect>
        </div>
      ),
    },
    {
      name: "Full width",
      layout: "padded",
      render: () => (
        <Field className="max-w-100">
          <FieldLabel htmlFor="ns-full">Status</FieldLabel>
          <NativeSelect id="ns-full" name="status">
            <NativeSelectOption value="">Select status</NativeSelectOption>
            <NativeSelectOption value="todo">Todo</NativeSelectOption>
            <NativeSelectOption value="in-progress">
              In Progress
            </NativeSelectOption>
            <NativeSelectOption value="done">Done</NativeSelectOption>
          </NativeSelect>
        </Field>
      ),
    },
    {
      name: "With groups",
      render: () => (
        <NativeSelect aria-label="Department" className="w-55">
          <NativeSelectOption value="">Select department</NativeSelectOption>
          <NativeSelectOptGroup label="Engineering">
            <NativeSelectOption value="frontend">Frontend</NativeSelectOption>
            <NativeSelectOption value="backend">Backend</NativeSelectOption>
            <NativeSelectOption value="devops">DevOps</NativeSelectOption>
          </NativeSelectOptGroup>
          <NativeSelectOptGroup label="Sales">
            <NativeSelectOption value="sales-rep">Sales Rep</NativeSelectOption>
            <NativeSelectOption value="account-manager">
              Account Manager
            </NativeSelectOption>
            <NativeSelectOption value="sales-director">
              Sales Director
            </NativeSelectOption>
          </NativeSelectOptGroup>
          <NativeSelectOptGroup label="Operations">
            <NativeSelectOption value="support">
              Customer Support
            </NativeSelectOption>
            <NativeSelectOption value="product">
              Product Manager
            </NativeSelectOption>
            <NativeSelectOption value="operations">
              Operations Manager
            </NativeSelectOption>
          </NativeSelectOptGroup>
        </NativeSelect>
      ),
    },
    {
      name: "With disabled options",
      render: () => (
        <Field className="w-55">
          <FieldLabel htmlFor="ns-disabled-options">Animal</FieldLabel>
          <NativeSelect id="ns-disabled-options" name="animal">
            <NativeSelectOption value="">Select an animal</NativeSelectOption>
            <NativeSelectOption value="dog">Dog</NativeSelectOption>
            <NativeSelectOption disabled value="cat">
              Cat (unavailable)
            </NativeSelectOption>
            <NativeSelectOption value="bird">Bird</NativeSelectOption>
            <NativeSelectOption disabled value="kangaroo">
              Kangaroo (unavailable)
            </NativeSelectOption>
            <NativeSelectOption value="elephant">Elephant</NativeSelectOption>
          </NativeSelect>
        </Field>
      ),
    },
    {
      name: "Disabled select",
      render: () => (
        <Field className="w-55" data-disabled>
          <FieldLabel htmlFor="ns-disabled">Status</FieldLabel>
          <NativeSelect disabled id="ns-disabled" name="status">
            <StatusOptions />
          </NativeSelect>
        </Field>
      ),
    },
    {
      name: "Invalid state",
      render: () => (
        <Field className="w-55" data-invalid>
          <FieldLabel htmlFor="ns-invalid">Status</FieldLabel>
          <NativeSelect
            aria-describedby="ns-invalid-error"
            aria-invalid
            id="ns-invalid"
            name="status"
          >
            <StatusOptions />
          </NativeSelect>
          <FieldError id="ns-invalid-error">Please select a status</FieldError>
        </Field>
      ),
    },
    {
      name: "Controlled",
      render: ControlledSelect,
    },
  ],
};
