import { ClockIcon, TruckIcon, ZapIcon } from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const PLANS = [
  {
    value: "starter",
    label: "Starter",
    description: "For side projects and small teams",
  },
  {
    value: "pro",
    label: "Pro",
    description: "Advanced reporting and analytics",
  },
  {
    value: "teams",
    label: "Teams",
    description: "Share access with up to 10 teammates",
  },
];

const MESSAGE_PLANS = [
  {
    value: "basic",
    label: "Basic Plan",
    description: "Includes 100 messages per month",
  },
  {
    value: "premium",
    label: "Premium Plan",
    description: "Includes 200 messages per month",
  },
  {
    value: "business",
    label: "Business Plan",
    description: "Unlimited messages",
  },
];

type Option = { value: string; label: string; description?: string };

function RadioRow({
  id,
  option,
  className,
  invalid,
}: {
  id: string;
  option: Option;
  className?: string;
  invalid?: boolean;
}) {
  const itemId = `${id}-${option.value}`;
  return (
    <Field orientation="horizontal" className={className}>
      <RadioGroupItem
        id={itemId}
        value={option.value}
        aria-invalid={invalid || undefined}
      />
      {option.description ? (
        <FieldContent>
          <FieldLabel htmlFor={itemId}>{option.label}</FieldLabel>
          <FieldDescription>{option.description}</FieldDescription>
        </FieldContent>
      ) : (
        <FieldLabel htmlFor={itemId}>{option.label}</FieldLabel>
      )}
    </Field>
  );
}

function ControlledRadioGroup() {
  const [value, setValue] = useState("pro");
  return (
    <div className="flex flex-col gap-4">
      <RadioGroup
        aria-labelledby="controlled-label"
        value={value}
        onValueChange={(next) => setValue(String(next))}
      >
        <Label id="controlled-label">Subscription plan</Label>
        {PLANS.map((plan) => (
          <RadioRow key={plan.value} id="controlled" option={plan} />
        ))}
      </RadioGroup>
      <p className="text-sm text-muted-foreground">
        Selected plan: <span className="font-medium">{value}</span>
      </p>
    </div>
  );
}

function UncontrolledRadioGroup() {
  const [selection, setSelection] = useState("pro");
  return (
    <div className="flex flex-col gap-4">
      <RadioGroup
        aria-labelledby="uncontrolled-label"
        defaultValue="pro"
        onValueChange={(next) => setSelection(String(next))}
      >
        <Label id="uncontrolled-label">Subscription plan</Label>
        {PLANS.map((plan) => (
          <RadioRow key={plan.value} id="uncontrolled" option={plan} />
        ))}
      </RadioGroup>
      <p className="text-sm text-muted-foreground">
        Last chosen plan: <span className="font-medium">{selection}</span>
      </p>
    </div>
  );
}

function ValidationRadioGroup() {
  const [value, setValue] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const invalid = submitted && value === null;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
      }}
    >
      <RadioGroup
        aria-labelledby="validation-label"
        name="plan-validation"
        value={value}
        onValueChange={(next) => setValue(String(next))}
      >
        <Label id="validation-label" required>
          Subscription plan
        </Label>
        {PLANS.map((plan) => (
          <RadioRow
            key={plan.value}
            id="validation"
            option={plan}
            invalid={invalid}
          />
        ))}
        {invalid && (
          <FieldError className="mt-4 px-0">
            Choose a subscription before continuing.
          </FieldError>
        )}
      </RadioGroup>
      <Button type="submit" className="mt-2">
        Submit
      </Button>
      {submitted && value && (
        <p className="text-sm text-muted-foreground">
          Your chosen plan is: {value}
        </p>
      )}
    </form>
  );
}

const DELIVERY = [
  {
    value: "standard",
    title: "Standard",
    description: "4-10 business days",
    price: "$5.00",
    icon: ClockIcon,
  },
  {
    value: "express",
    title: "Express",
    description: "2-5 business days",
    price: "$16.00",
    icon: TruckIcon,
  },
  {
    value: "super-fast",
    title: "Super Fast",
    description: "1 business day",
    price: "$25.00",
    icon: ZapIcon,
  },
];

export const stories: StoryFile = {
  description:
    "Radio groups let users select a single option from a list of mutually exclusive options.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <RadioGroup aria-labelledby="basic-label" defaultValue="premium">
          <Label id="basic-label">Plan selection</Label>
          <FieldDescription>
            Choose the plan that suits you best
          </FieldDescription>
          {MESSAGE_PLANS.map((plan) => (
            <RadioRow key={plan.value} id="basic" option={plan} />
          ))}
        </RadioGroup>
      ),
    },
    {
      name: "Horizontal orientation",
      render: () => (
        <div className="flex flex-col gap-4">
          <Label id="horizontal-label">Subscription plan</Label>
          <RadioGroup
            aria-labelledby="horizontal-label"
            defaultValue="pro"
            orientation="horizontal"
          >
            {[
              {
                value: "starter",
                label: "Starter",
                description: "For side projects",
              },
              { value: "pro", label: "Pro", description: "Advanced reporting" },
              {
                value: "teams",
                label: "Teams",
                description: "Up to 10 teammates",
              },
            ].map((plan) => (
              <RadioRow
                key={plan.value}
                id="horizontal"
                option={plan}
                className="w-auto"
              />
            ))}
          </RadioGroup>
        </div>
      ),
    },
    {
      name: "Variants",
      description:
        "`default` (HeroUI primary) for most cases, `secondary` for lower emphasis on surfaces.",
      render: () => (
        <div className="flex flex-col gap-8">
          {(["default", "secondary"] as const).map((variant) => (
            <div key={variant} className="flex flex-col gap-2">
              <p className="text-sm font-medium text-muted-foreground">
                {variant === "default" ? "Primary" : "Secondary"} variant
              </p>
              <RadioGroup
                aria-label={`${variant} variant`}
                defaultValue="option1"
                variant={variant}
              >
                <RadioRow
                  id={`variant-${variant}`}
                  option={{
                    value: "option1",
                    label: "Option 1",
                    description:
                      variant === "default"
                        ? "Standard styling with default background"
                        : "Lower emphasis variant for use in surfaces",
                  }}
                />
                <RadioRow
                  id={`variant-${variant}`}
                  option={{
                    value: "option2",
                    label: "Option 2",
                    description: `Another option with ${variant === "default" ? "primary" : "secondary"} styling`,
                  }}
                />
              </RadioGroup>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "In surface",
      description: "Use the `secondary` variant on surface backgrounds.",
      layout: "padded",
      render: () => (
        <div className="w-full rounded-3xl bg-surface p-6 shadow-surface">
          <RadioGroup
            aria-labelledby="surface-label"
            defaultValue="premium"
            variant="secondary"
          >
            <Label id="surface-label">Plan selection</Label>
            <FieldDescription>
              Choose the plan that suits you best
            </FieldDescription>
            {MESSAGE_PLANS.map((plan) => (
              <RadioRow key={plan.value} id="surface" option={plan} />
            ))}
          </RadioGroup>
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <RadioGroup
          aria-labelledby="disabled-label"
          defaultValue="pro"
          disabled
          className="max-w-sm"
        >
          <Label id="disabled-label" className="status-disabled">
            Subscription plan
          </Label>
          <FieldDescription className="opacity-50">
            Plan changes are temporarily paused while we roll out updates.
          </FieldDescription>
          {PLANS.map((plan) => (
            <Field
              key={plan.value}
              orientation="horizontal"
              data-disabled="true"
            >
              <RadioGroupItem
                id={`disabled-${plan.value}`}
                value={plan.value}
              />
              <FieldContent>
                <FieldLabel htmlFor={`disabled-${plan.value}`}>
                  {plan.label}
                </FieldLabel>
                <FieldDescription>{plan.description}</FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </RadioGroup>
      ),
    },
    { name: "Controlled", render: ControlledRadioGroup },
    { name: "Uncontrolled", render: UncontrolledRadioGroup },
    { name: "Validation", render: ValidationRadioGroup },
    {
      name: "Delivery options",
      description: "Choice cards: a FieldLabel wrapping each radio row.",
      layout: "padded",
      render: () => (
        <RadioGroup
          aria-labelledby="delivery-label"
          defaultValue="express"
          variant="secondary"
          className="gap-4"
        >
          <Label id="delivery-label">Delivery method</Label>
          <div className="grid gap-4 md:grid-cols-3">
            {DELIVERY.map((option) => (
              <FieldLabel
                key={option.value}
                htmlFor={`delivery-${option.value}`}
              >
                <Field orientation="horizontal">
                  <FieldContent>
                    <option.icon className="mb-2 size-5 text-muted-foreground" />
                    <span>{option.title}</span>
                    <FieldDescription>{option.description}</FieldDescription>
                    <span className="mt-4 text-sm font-semibold">
                      {option.price}
                    </span>
                  </FieldContent>
                  <RadioGroupItem
                    id={`delivery-${option.value}`}
                    value={option.value}
                  />
                </Field>
              </FieldLabel>
            ))}
          </div>
        </RadioGroup>
      ),
    },
  ],
};
