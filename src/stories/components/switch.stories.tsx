import {
  BellIcon,
  BellOffIcon,
  CheckIcon,
  MicIcon,
  MicOffIcon,
  MoonIcon,
  PowerIcon,
  SunIcon,
  Volume2Icon,
  VolumeOffIcon,
} from "lucide-react";
import { type ComponentProps, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

const ICON_SWITCHES = [
  {
    key: "check",
    on: CheckIcon,
    off: PowerIcon,
    checkedClass: "data-checked:bg-success/80",
  },
  { key: "dark-mode", on: SunIcon, off: MoonIcon, checkedClass: "" },
  {
    key: "microphone",
    on: MicOffIcon,
    off: MicIcon,
    checkedClass: "data-checked:bg-danger/80",
  },
  {
    key: "notification",
    on: BellIcon,
    off: BellOffIcon,
    checkedClass: "data-checked:bg-warning/80",
  },
  {
    key: "volume",
    on: VolumeOffIcon,
    off: Volume2Icon,
    checkedClass: "data-checked:bg-primary/80",
  },
];

function IconSwitch({ item }: { item: (typeof ICON_SWITCHES)[number] }) {
  const [checked, setChecked] = useState(true);
  const Icon = checked ? item.on : item.off;
  return (
    <Switch
      size="lg"
      aria-label={item.key}
      checked={checked}
      onCheckedChange={setChecked}
      className={item.checkedClass}
    >
      <span>
        <Icon
          className={checked ? "size-3 opacity-100" : "size-3 opacity-70"}
          strokeWidth={2.5}
        />
      </span>
    </Switch>
  );
}

function SwitchRow({
  id,
  label,
  ...props
}: ComponentProps<typeof Switch> & { id: string; label: string }) {
  return (
    <Field orientation="horizontal" className="w-auto">
      <Switch id={id} {...props} />
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
    </Field>
  );
}

function ControlledSwitch() {
  const [checked, setChecked] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <SwitchRow
        id="controlled"
        label="Enable notifications"
        checked={checked}
        onCheckedChange={setChecked}
      />
      <p className="text-sm text-muted-foreground">
        Switch is {checked ? "on" : "off"}
      </p>
    </div>
  );
}

function FormSwitches() {
  const [result, setResult] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setResult(
          `Notifications: ${data.get("notifications") ? "on" : "off"}, Marketing: ${data.get("marketing") ? "on" : "off"}, Newsletter: ${data.get("newsletter") ? "on" : "off"}`,
        );
      }}
    >
      <div className="flex flex-col gap-4">
        <SwitchRow
          id="form-notifications"
          name="notifications"
          label="Enable notifications"
          defaultChecked
        />
        <SwitchRow
          id="form-marketing"
          name="marketing"
          label="Receive marketing updates"
        />
        <SwitchRow
          id="form-newsletter"
          name="newsletter"
          label="Subscribe to newsletter"
        />
      </div>
      <Button type="submit" className="mt-2">
        Submit
      </Button>
      {result && <p className="text-sm text-muted-foreground">{result}</p>}
    </form>
  );
}

export const stories: StoryFile = {
  description:
    "A toggle switch component for boolean states. The thumb slides over 300ms on a fluid ease-out curve.",
  stories: [
    {
      name: "Basic",
      render: () => <SwitchRow id="basic" label="Enable notifications" />,
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex gap-6">
          <SwitchRow id="size-sm" size="sm" label="Small" />
          <SwitchRow id="size-md" label="Medium" />
          <SwitchRow id="size-lg" size="lg" label="Large" />
        </div>
      ),
    },
    {
      name: "With icons",
      description: "Children render inside the thumb.",
      render: () => (
        <div className="flex gap-3">
          {ICON_SWITCHES.map((item) => (
            <IconSwitch key={item.key} item={item} />
          ))}
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <div className="flex flex-col gap-4">
          <SwitchRow id="disabled" disabled label="Enable notifications" />
          <SwitchRow
            id="disabled-on"
            disabled
            defaultChecked
            label="Enabled and disabled"
          />
        </div>
      ),
    },
    {
      name: "Without label",
      render: () => <Switch aria-label="Enable notifications" />,
    },
    {
      name: "With description",
      render: () => (
        <Field orientation="horizontal" className="max-w-sm">
          <Switch id="public-profile" />
          <FieldContent>
            <FieldLabel htmlFor="public-profile">Public profile</FieldLabel>
            <FieldDescription>
              Allow others to see your profile information
            </FieldDescription>
          </FieldContent>
        </Field>
      ),
    },
    {
      name: "Default selected",
      render: () => (
        <SwitchRow
          id="default-on"
          defaultChecked
          label="Enable notifications"
        />
      ),
    },
    { name: "Controlled", render: ControlledSwitch },
    {
      name: "Label position",
      render: () => (
        <div className="flex flex-col gap-4">
          <SwitchRow id="label-after" label="Label after" />
          <Field orientation="horizontal" className="w-auto">
            <Label htmlFor="label-before">Label before</Label>
            <Switch id="label-before" />
          </Field>
        </div>
      ),
    },
    {
      name: "Group",
      render: () => (
        <div className="flex flex-col gap-4">
          <SwitchRow id="group-notifications" label="Allow Notifications" />
          <SwitchRow id="group-marketing" label="Marketing emails" />
          <SwitchRow id="group-social" label="Social media updates" />
        </div>
      ),
    },
    {
      name: "Group horizontal",
      render: () => (
        <div className="flex flex-row gap-4 overflow-x-auto">
          <SwitchRow id="h-notifications" label="Notifications" />
          <SwitchRow id="h-marketing" label="Marketing" />
          <SwitchRow id="h-social" label="Social" />
        </div>
      ),
    },
    { name: "Form integration", render: FormSwitches },
  ],
};
