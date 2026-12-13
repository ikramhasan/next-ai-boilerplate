import { SaveIcon } from "lucide-react";
import { type SyntheticEvent, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

function ValidationFields() {
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const usernameInvalid = username.length > 0 && username.length < 3;
  const bioInvalid = bio.length > 0 && bio.length < 20;

  return (
    <div className="flex w-full max-w-64 flex-col gap-4">
      <Field data-invalid={usernameInvalid || undefined}>
        <FieldLabel htmlFor="field-validation-username" required>
          Username
        </FieldLabel>
        <Input
          aria-invalid={usernameInvalid || undefined}
          id="field-validation-username"
          onChange={(event) => setUsername(event.target.value)}
          placeholder="jane_doe"
          required
          value={username}
        />
        {usernameInvalid ? (
          <FieldError>Username must be at least 3 characters.</FieldError>
        ) : (
          <FieldDescription>
            Choose a unique username for your profile.
          </FieldDescription>
        )}
      </Field>
      <Field data-invalid={bioInvalid || undefined}>
        <FieldLabel htmlFor="field-validation-bio" required>
          Bio
        </FieldLabel>
        <Textarea
          aria-invalid={bioInvalid || undefined}
          id="field-validation-bio"
          onChange={(event) => setBio(event.target.value)}
          placeholder="Tell us about yourself..."
          required
          value={bio}
        />
        {bioInvalid ? (
          <FieldError>Bio must contain at least 20 characters.</FieldError>
        ) : (
          <FieldDescription>
            Minimum 20 characters ({bio.length}/20).
          </FieldDescription>
        )}
      </Field>
    </div>
  );
}

function ControlledFields() {
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  return (
    <div className="flex w-full max-w-64 flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="field-controlled-name">Display name</FieldLabel>
        <Input
          id="field-controlled-name"
          onChange={(event) => setName(event.target.value)}
          placeholder="Jane"
          value={name}
        />
        <FieldDescription>Characters: {name.length}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="field-controlled-bio">Bio</FieldLabel>
        <Textarea
          id="field-controlled-bio"
          onChange={(event) => setBio(event.target.value)}
          placeholder="Tell us about yourself..."
          value={bio}
        />
        <FieldDescription>Characters: {bio.length} / 200</FieldDescription>
      </Field>
    </div>
  );
}

function FieldErrorBasic() {
  const [value, setValue] = useState("jr");
  const invalid = value.length > 0 && value.length < 3;
  return (
    <Field className="w-64" data-invalid={invalid || undefined}>
      <FieldLabel htmlFor="field-error-username">Username</FieldLabel>
      <Input
        aria-invalid={invalid || undefined}
        id="field-error-username"
        onChange={(event) => setValue(event.target.value)}
        placeholder="Enter username"
        value={value}
      />
      {invalid && (
        <FieldError>Username must be at least 3 characters</FieldError>
      )}
    </Field>
  );
}

function ProfileFieldset({ variant }: { variant: "primary" | "secondary" }) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: Record<string, string> = {};
    if (String(data.get("name")).length < 3) {
      next.name = "Name must be at least 3 characters";
    }
    if (!String(data.get("email")).includes("@")) {
      next.email = "Please enter a valid email address";
    }
    if (String(data.get("bio")).length < 10) {
      next.bio = "Bio must be at least 10 characters";
    }
    setErrors(next);
  };

  const id = `fieldset-${variant}`;

  return (
    <form
      className="w-full max-w-96"
      noValidate
      onReset={() => setErrors({})}
      onSubmit={onSubmit}
    >
      <FieldSet>
        <FieldLegend>Profile Settings</FieldLegend>
        <FieldDescription>Update your profile information.</FieldDescription>
        <FieldGroup>
          <Field data-invalid={errors.name ? true : undefined}>
            <FieldLabel htmlFor={`${id}-name`} required>
              Name
            </FieldLabel>
            <Input
              aria-invalid={errors.name ? true : undefined}
              id={`${id}-name`}
              name="name"
              placeholder="John Doe"
              variant={variant}
            />
            <FieldError>{errors.name}</FieldError>
          </Field>
          <Field data-invalid={errors.email ? true : undefined}>
            <FieldLabel htmlFor={`${id}-email`} required>
              Email
            </FieldLabel>
            <Input
              aria-invalid={errors.email ? true : undefined}
              id={`${id}-email`}
              name="email"
              placeholder="john@example.com"
              type="email"
              variant={variant}
            />
            <FieldError>{errors.email}</FieldError>
          </Field>
          <Field data-invalid={errors.bio ? true : undefined}>
            <FieldLabel htmlFor={`${id}-bio`} required>
              Bio
            </FieldLabel>
            <Textarea
              aria-invalid={errors.bio ? true : undefined}
              id={`${id}-bio`}
              name="bio"
              placeholder="Tell us about yourself..."
              variant={variant}
            />
            <FieldDescription>Minimum 10 characters</FieldDescription>
            <FieldError>{errors.bio}</FieldError>
          </Field>
        </FieldGroup>
        <div className="flex items-center gap-2 pt-1">
          <Button type="submit">
            <SaveIcon />
            Save changes
          </Button>
          <Button
            type="reset"
            variant={variant === "secondary" ? "tertiary" : "secondary"}
          >
            Cancel
          </Button>
        </div>
      </FieldSet>
    </form>
  );
}

export const stories: StoryFile = {
  description:
    "Compose labels, controls, descriptions, and inline validation into fields and fieldsets.",
  layout: "padded",
  stories: [
    {
      name: "Basic",
      layout: "centered",
      render: () => (
        <Field className="max-w-64">
          <FieldLabel htmlFor="field-basic">Email</FieldLabel>
          <Input id="field-basic" placeholder="Enter your email" type="email" />
        </Field>
      ),
    },
    {
      name: "In surface",
      description:
        "On a surface, use the `secondary` variant on Input and Textarea.",
      layout: "centered",
      render: () => (
        <div className="flex w-full max-w-96 min-w-85 flex-col gap-4 rounded-3xl bg-surface p-6 shadow-surface">
          <Field>
            <FieldLabel htmlFor="field-surface-name">Your name</FieldLabel>
            <Input
              id="field-surface-name"
              placeholder="John"
              variant="secondary"
            />
            <FieldDescription>
              We&apos;ll never share this with anyone else
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="field-surface-email">Email</FieldLabel>
            <Input
              id="field-surface-email"
              placeholder="john@example.com"
              type="email"
              variant="secondary"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="field-surface-bio">Bio</FieldLabel>
            <Textarea
              id="field-surface-bio"
              placeholder="Tell us about yourself..."
              rows={4}
              variant="secondary"
            />
            <FieldDescription>Minimum 4 rows</FieldDescription>
          </Field>
        </div>
      ),
    },
    {
      name: "With description",
      layout: "centered",
      render: () => (
        <Field className="max-w-64">
          <FieldLabel htmlFor="field-description">Username</FieldLabel>
          <Input id="field-description" placeholder="Enter username" />
          <FieldDescription>
            Choose a unique username for your account
          </FieldDescription>
        </Field>
      ),
    },
    {
      name: "Required field",
      layout: "centered",
      render: () => (
        <Field className="max-w-64">
          <FieldLabel htmlFor="field-required" required>
            Full Name
          </FieldLabel>
          <Input id="field-required" placeholder="John Doe" required />
          <FieldDescription>This field is required</FieldDescription>
        </Field>
      ),
    },
    {
      name: "Disabled state",
      layout: "centered",
      render: () => (
        <Field className="max-w-64" data-disabled>
          <FieldLabel htmlFor="field-disabled">Account ID</FieldLabel>
          <Input
            defaultValue="USR-12345"
            disabled
            id="field-disabled"
            placeholder="Auto-generated"
          />
          <FieldDescription>This field cannot be edited</FieldDescription>
        </Field>
      ),
    },
    {
      name: "Full width",
      render: () => (
        <div className="flex w-full max-w-100 flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="field-full-name">Your name</FieldLabel>
            <Input id="field-full-name" placeholder="John" />
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="field-full-password" required>
              Password
            </FieldLabel>
            <Input aria-invalid id="field-full-password" type="password" />
            <FieldError>Password must be longer than 8 characters</FieldError>
          </Field>
        </div>
      ),
    },
    {
      name: "Validation",
      description: "Type fewer than 3 (or 20) characters to see the error.",
      layout: "centered",
      render: ValidationFields,
    },
    {
      name: "Controlled",
      layout: "centered",
      render: ControlledFields,
    },
    {
      name: "Error message",
      layout: "centered",
      render: () => (
        <Field className="max-w-64" data-invalid>
          <FieldLabel htmlFor="field-error-message">Email</FieldLabel>
          <Input
            aria-invalid
            id="field-error-message"
            placeholder="user@example.com"
            type="email"
          />
          <FieldError>Please enter a valid email address</FieldError>
        </Field>
      ),
    },
    {
      name: "Field error",
      description: "FieldError fades in when the field becomes invalid.",
      layout: "centered",
      render: FieldErrorBasic,
    },
    {
      name: "Multiple errors",
      layout: "centered",
      render: () => (
        <Field className="max-w-64" data-invalid>
          <FieldLabel htmlFor="field-multiple-errors">Password</FieldLabel>
          <Input aria-invalid id="field-multiple-errors" type="password" />
          <FieldError
            errors={[
              { message: "Must be at least 8 characters" },
              { message: "Must contain a number" },
            ]}
          />
        </Field>
      ),
    },
    {
      name: "Textarea",
      layout: "centered",
      render: () => (
        <Field className="max-w-64">
          <FieldLabel htmlFor="field-textarea">Message</FieldLabel>
          <Textarea
            id="field-textarea"
            placeholder="Write your message here..."
            rows={4}
          />
          <FieldDescription>Maximum 500 characters</FieldDescription>
        </Field>
      ),
    },
    {
      name: "Input types",
      layout: "centered",
      render: () => (
        <div className="flex w-full max-w-64 flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="field-type-password">Password</FieldLabel>
            <Input
              id="field-type-password"
              placeholder="••••••••"
              type="password"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="field-type-age">Age</FieldLabel>
            <Input
              id="field-type-age"
              max="150"
              min="0"
              placeholder="21"
              type="number"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="field-type-email">Email</FieldLabel>
            <Input
              id="field-type-email"
              placeholder="user@example.com"
              type="email"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="field-type-website">Website</FieldLabel>
            <Input
              id="field-type-website"
              placeholder="https://example.com"
              type="url"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="field-type-phone">Phone</FieldLabel>
            <Input
              id="field-type-phone"
              placeholder="+1 (555) 000-0000"
              type="tel"
            />
          </Field>
        </div>
      ),
    },
    {
      name: "Fieldset",
      description: "Submit empty to see validation; Cancel resets.",
      layout: "centered",
      render: () => <ProfileFieldset variant="primary" />,
    },
    {
      name: "Fieldset in surface",
      layout: "centered",
      render: () => (
        <div className="w-full max-w-110 min-w-95 rounded-3xl bg-surface p-6 shadow-surface">
          <ProfileFieldset variant="secondary" />
        </div>
      ),
    },
    {
      name: "Horizontal",
      description: "A checkbox beside its label and description.",
      layout: "centered",
      render: () => (
        <FieldGroup className="max-w-80">
          <Field orientation="horizontal">
            <Checkbox defaultChecked id="field-horizontal-terms" />
            <FieldContent>
              <FieldLabel htmlFor="field-horizontal-terms">
                Accept terms and conditions
              </FieldLabel>
              <FieldDescription>
                You agree to our Terms of Service and Privacy Policy.
              </FieldDescription>
            </FieldContent>
          </Field>
          <FieldSeparator>Or</FieldSeparator>
          <Field data-disabled orientation="horizontal">
            <Checkbox disabled id="field-horizontal-disabled" />
            <FieldLabel htmlFor="field-horizontal-disabled">
              Send me marketing emails
            </FieldLabel>
          </Field>
        </FieldGroup>
      ),
    },
    {
      name: "Choice cards",
      description: "A FieldLabel that wraps a whole Field becomes a card.",
      layout: "centered",
      render: () => (
        <FieldSet className="w-full max-w-80">
          <FieldLegend variant="label">Plan</FieldLegend>
          <RadioGroup className="gap-3" defaultValue="pro">
            <FieldLabel htmlFor="field-plan-free">
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>Free</FieldTitle>
                  <FieldDescription>For side projects.</FieldDescription>
                </FieldContent>
                <RadioGroupItem id="field-plan-free" value="free" />
              </Field>
            </FieldLabel>
            <FieldLabel htmlFor="field-plan-pro">
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>Pro</FieldTitle>
                  <FieldDescription>For teams shipping daily.</FieldDescription>
                </FieldContent>
                <RadioGroupItem id="field-plan-pro" value="pro" />
              </Field>
            </FieldLabel>
          </RadioGroup>
        </FieldSet>
      ),
    },
  ],
};
