import {
  ArrowUpIcon,
  AtSignIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  GlobeIcon,
  MailIcon,
  MicIcon,
  PlugIcon,
  PlusIcon,
} from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";

function EmailGroup({
  id,
  variant,
}: {
  id: string;
  variant?: "primary" | "secondary";
}) {
  return (
    <InputGroup variant={variant}>
      <InputGroupAddon>
        <MailIcon />
      </InputGroupAddon>
      <InputGroupInput id={id} placeholder="name@email.com" />
    </InputGroup>
  );
}

function PriceGroup({
  id,
  invalid,
  disabled,
  defaultValue,
}: {
  id: string;
  invalid?: boolean;
  disabled?: boolean;
  defaultValue?: string;
}) {
  return (
    <InputGroup>
      <InputGroupAddon>
        <InputGroupText>$</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput
        aria-invalid={invalid || undefined}
        defaultValue={defaultValue}
        disabled={disabled}
        id={id}
        placeholder="0"
        type="number"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>USD</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}

function PasswordToggle() {
  const [visible, setVisible] = useState(false);
  return (
    <Field className="max-w-70">
      <FieldLabel htmlFor="ig-password-toggle">Password</FieldLabel>
      <InputGroup>
        <InputGroupInput
          defaultValue="87$2h.3diua"
          id="ig-password-toggle"
          type={visible ? "text" : "password"}
        />
        <InputGroupAddon align="inline-end" className="has-[>button]:pe-0">
          <InputGroupButton
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible(!visible)}
            size="icon-sm"
          >
            {visible ? <EyeIcon /> : <EyeOffIcon />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}

function PromptComposer() {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  return (
    <InputGroup className="w-sm gap-2 rounded-3xl py-2 sm:w-lg">
      <InputGroupAddon align="block-start" className="pt-0">
        <Button size="sm" variant="outline">
          <AtSignIcon />
          Add Context
        </Button>
      </InputGroupAddon>
      <InputGroupTextarea
        aria-label="Prompt input"
        className="resize-none px-3.5 py-0"
        onChange={(event) => setValue(event.target.value)}
        placeholder="Assign tasks or ask anything..."
        rows={5}
        value={value}
      />
      <InputGroupAddon align="block-end" className="gap-1.5 pb-0">
        <Button aria-label="Attach file" size="icon-sm" variant="tertiary">
          <PlusIcon />
        </Button>
        <Button aria-label="Connect apps" size="icon-sm" variant="tertiary">
          <PlugIcon />
        </Button>
        <div className="ms-auto flex items-center gap-1.5">
          <Button aria-label="Voice input" size="icon-sm" variant="ghost">
            <MicIcon />
          </Button>
          <Button
            aria-label="Send prompt"
            disabled={!value.trim() || submitting}
            onClick={() => {
              setSubmitting(true);
              setTimeout(() => {
                setSubmitting(false);
                setValue("");
              }, 1000);
            }}
            size="icon-sm"
          >
            {submitting ? <Spinner /> : <ArrowUpIcon />}
          </Button>
        </div>
      </InputGroupAddon>
    </InputGroup>
  );
}

export const stories: StoryFile = {
  description:
    "Group an input with prefix and suffix addons: icons, text, buttons, or keyboard hints.",
  stories: [
    {
      name: "Default",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-default">Email address</FieldLabel>
          <EmailGroup id="ig-default" />
        </Field>
      ),
    },
    {
      name: "Variants",
      description:
        "`primary` (default) has a shadow; `secondary` is lower emphasis, for fields on a surface.",
      render: () => (
        <div className="flex flex-col gap-4">
          <Field className="w-70">
            <FieldLabel htmlFor="ig-primary">Primary variant</FieldLabel>
            <EmailGroup id="ig-primary" variant="primary" />
          </Field>
          <Field className="w-70">
            <FieldLabel htmlFor="ig-secondary">Secondary variant</FieldLabel>
            <EmailGroup id="ig-secondary" variant="secondary" />
          </Field>
        </div>
      ),
    },
    {
      name: "In surface",
      render: () => (
        <div className="rounded-2xl bg-surface p-6 shadow-surface">
          <Field className="w-70">
            <FieldLabel htmlFor="ig-surface">Email address</FieldLabel>
            <EmailGroup id="ig-surface" variant="secondary" />
            <FieldDescription>
              We&apos;ll never share this with anyone else
            </FieldDescription>
          </Field>
        </div>
      ),
    },
    {
      name: "Loading state",
      render: () => (
        <InputGroup className="max-w-70">
          <InputGroupInput aria-label="Status" defaultValue="Sending..." />
          <InputGroupAddon align="inline-end">
            <Spinner className="size-4" />
          </InputGroupAddon>
        </InputGroup>
      ),
    },
    {
      name: "Required field",
      render: () => (
        <div className="flex w-70 flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="ig-required-email" required>
              Email address
            </FieldLabel>
            <EmailGroup id="ig-required-email" />
          </Field>
          <Field>
            <FieldLabel htmlFor="ig-required-price" required>
              Set a price
            </FieldLabel>
            <PriceGroup id="ig-required-price" />
            <FieldDescription>What customers would pay</FieldDescription>
          </Field>
        </div>
      ),
    },
    {
      name: "Disabled state",
      render: () => (
        <div className="flex w-70 flex-col gap-4">
          <Field data-disabled>
            <FieldLabel htmlFor="ig-disabled-email">Email address</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <MailIcon />
              </InputGroupAddon>
              <InputGroupInput
                defaultValue="name@email.com"
                disabled
                id="ig-disabled-email"
              />
            </InputGroup>
          </Field>
          <Field data-disabled>
            <FieldLabel htmlFor="ig-disabled-price">Set a price</FieldLabel>
            <PriceGroup defaultValue="10" disabled id="ig-disabled-price" />
          </Field>
        </div>
      ),
    },
    {
      name: "Full width",
      layout: "padded",
      render: () => (
        <div className="flex w-full max-w-100 flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="ig-full-email">Email address</FieldLabel>
            <EmailGroup id="ig-full-email" />
          </Field>
          <Field>
            <FieldLabel htmlFor="ig-full-password">Password</FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="ig-full-password"
                placeholder="Enter password"
                type="password"
              />
              <InputGroupAddon align="inline-end">
                <EyeIcon />
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </div>
      ),
    },
    {
      name: "Text prefix",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-text-prefix">Website</FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <InputGroupText>https://</InputGroupText>
            </InputGroupAddon>
            <InputGroupInput defaultValue="heroui.com" id="ig-text-prefix" />
          </InputGroup>
        </Field>
      ),
    },
    {
      name: "Text suffix",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-text-suffix">Website</FieldLabel>
          <InputGroup>
            <InputGroupInput defaultValue="heroui" id="ig-text-suffix" />
            <InputGroupAddon align="inline-end">
              <InputGroupText>.com</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      ),
    },
    {
      name: "Icon prefix and text suffix",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-icon-text">Website</FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <GlobeIcon />
            </InputGroupAddon>
            <InputGroupInput defaultValue="heroui" id="ig-icon-text" />
            <InputGroupAddon align="inline-end">
              <InputGroupText>.com</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      ),
    },
    {
      name: "Copy button suffix",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-copy">Website</FieldLabel>
          <InputGroup>
            <InputGroupInput defaultValue="heroui.com" id="ig-copy" />
            <InputGroupAddon align="inline-end" className="has-[>button]:pe-0">
              <InputGroupButton aria-label="Copy" size="icon-sm">
                <CopyIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      ),
    },
    {
      name: "Icon prefix and copy button",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-icon-copy">Website</FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <GlobeIcon />
            </InputGroupAddon>
            <InputGroupInput defaultValue="heroui.com" id="ig-icon-copy" />
            <InputGroupAddon align="inline-end" className="has-[>button]:pe-0">
              <InputGroupButton aria-label="Copy" size="icon-sm">
                <CopyIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      ),
    },
    {
      name: "Password toggle",
      render: PasswordToggle,
    },
    {
      name: "Keyboard shortcut",
      render: () => (
        <InputGroup className="max-w-70">
          <InputGroupInput aria-label="Command" placeholder="Command" />
          <InputGroupAddon align="inline-end">
            <Kbd>
              <abbr title="Command">⌘</abbr>K
            </Kbd>
          </InputGroupAddon>
        </InputGroup>
      ),
    },
    {
      name: "Badge suffix",
      render: () => (
        <InputGroup className="max-w-70">
          <InputGroupInput
            aria-label="Email address"
            placeholder="Email address"
          />
          <InputGroupAddon align="inline-end" className="pe-2">
            <Badge color="accent" variant="soft">
              Pro
            </Badge>
          </InputGroupAddon>
        </InputGroup>
      ),
    },
    {
      name: "Small buttons",
      description:
        "Extra-small text and icon buttons, as the combobox trigger and clear button use them.",
      render: () => (
        <InputGroup className="max-w-70">
          <InputGroupInput aria-label="Search" placeholder="Search..." />
          <InputGroupAddon align="inline-end">
            <InputGroupButton>Clear</InputGroupButton>
            <InputGroupButton aria-label="Add" size="icon-xs">
              <PlusIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ),
    },
    {
      name: "Validation",
      render: () => (
        <div className="flex w-70 flex-col gap-4">
          <Field data-invalid>
            <FieldLabel htmlFor="ig-invalid-email" required>
              Email address
            </FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <MailIcon />
              </InputGroupAddon>
              <InputGroupInput
                aria-invalid
                id="ig-invalid-email"
                placeholder="name@email.com"
              />
            </InputGroup>
            <FieldError>Please enter a valid email address</FieldError>
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="ig-invalid-price" required>
              Set a price
            </FieldLabel>
            <PriceGroup id="ig-invalid-price" invalid />
            <FieldError>Price must be greater than 0</FieldError>
          </Field>
        </div>
      ),
    },
    {
      name: "With prefix and suffix",
      render: () => (
        <Field className="max-w-70">
          <FieldLabel htmlFor="ig-prefix-suffix">Set a price</FieldLabel>
          <PriceGroup defaultValue="10" id="ig-prefix-suffix" />
          <FieldDescription>What customers would pay</FieldDescription>
        </Field>
      ),
    },
    {
      name: "With textarea",
      description:
        "A textarea with block addons: the shell grows with the content.",
      render: PromptComposer,
    },
    {
      name: "Textarea with prefix",
      render: () => (
        <Field className="max-w-100">
          <FieldLabel htmlFor="ig-feedback">Your feedback</FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <MailIcon />
            </InputGroupAddon>
            <InputGroupTextarea
              className="resize-none"
              id="ig-feedback"
              placeholder="Share your thoughts, suggestions, or issues..."
              rows={5}
            />
          </InputGroup>
          <FieldDescription>Maximum 500 characters.</FieldDescription>
        </Field>
      ),
    },
  ],
};
