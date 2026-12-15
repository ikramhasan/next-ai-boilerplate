import { type SyntheticEvent, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldError } from "@/components/ui/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";

// Same pattern as input-otp's REGEXP_ONLY_CHARS. Importing it from the package
// here would evaluate the package (and its React context) on the server, where
// the story registry is read.
const ONLY_LETTERS = "^[a-zA-Z]+$";

function SixSlots() {
  return (
    <>
      <InputOTPGroup>
        <InputOTPSlot index={0} />
        <InputOTPSlot index={1} />
        <InputOTPSlot index={2} />
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        <InputOTPSlot index={3} />
        <InputOTPSlot index={4} />
        <InputOTPSlot index={5} />
      </InputOTPGroup>
    </>
  );
}

function Resend() {
  return (
    <div className="flex items-center gap-1.25 px-1 pt-1">
      <p className="text-sm text-muted-foreground">
        Didn&apos;t receive a code?
      </p>
      <Link
        className="text-sm font-medium text-foreground underline underline-offset-4"
        href="/storyboard"
      >
        Resend
      </Link>
    </div>
  );
}

function ControlledOTP() {
  const [value, setValue] = useState("");
  return (
    <div className="flex w-70 flex-col gap-2">
      <Label htmlFor="otp-controlled">Verify account</Label>
      <InputOTP
        id="otp-controlled"
        maxLength={6}
        onChange={setValue}
        value={value}
      >
        <SixSlots />
      </InputOTP>
      <FieldDescription>
        {value.length > 0 ? (
          <>
            Value: {value} ({value.length}/6) •{" "}
            <button
              className="font-medium text-foreground underline"
              onClick={() => setValue("")}
              type="button"
            >
              Clear
            </button>
          </>
        ) : (
          "Enter a 6-digit code"
        )}
      </FieldDescription>
    </div>
  );
}

function OnCompleteOTP() {
  const [value, setValue] = useState("");
  const [complete, setComplete] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setTimeout(() => {
      setSubmitting(false);
      setValue("");
      setComplete(false);
    }, 2000);
  };

  return (
    <form className="flex w-70 flex-col gap-2" onSubmit={handleSubmit}>
      <Label htmlFor="otp-complete">Verify account</Label>
      <InputOTP
        id="otp-complete"
        maxLength={6}
        onChange={(next) => {
          setValue(next);
          setComplete(false);
        }}
        onComplete={() => setComplete(true)}
        value={value}
      >
        <SixSlots />
      </InputOTP>
      <Button
        className="mt-2 w-full"
        disabled={!complete || submitting}
        type="submit"
      >
        {submitting ? (
          <>
            <Spinner />
            Verifying...
          </>
        ) : (
          "Verify Code"
        )}
      </Button>
    </form>
  );
}

function FormExampleOTP() {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (value.length !== 6) {
      setError("Please enter all 6 digits");
      return;
    }
    setSubmitting(true);
    setTimeout(() => {
      if (value === "123456") {
        setValue("");
      } else {
        setError("Invalid code. Please try again.");
      }
      setSubmitting(false);
    }, 1500);
  };

  return (
    <form className="flex w-70 flex-col gap-4" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="otp-form">Two-factor authentication</Label>
        <FieldDescription>
          Enter the 6-digit code from your authenticator app
        </FieldDescription>
        <InputOTP
          aria-describedby={error ? "otp-form-error" : undefined}
          aria-invalid={error ? true : undefined}
          id="otp-form"
          maxLength={6}
          onChange={(next) => {
            setValue(next);
            setError("");
          }}
          value={value}
        >
          <SixSlots />
        </InputOTP>
        {error && <FieldError id="otp-form-error">{error}</FieldError>}
      </div>
      <Button
        className="w-full"
        disabled={value.length !== 6 || submitting}
        type="submit"
      >
        {submitting ? (
          <>
            <Spinner />
            Verifying...
          </>
        ) : (
          "Verify"
        )}
      </Button>
      <div className="flex items-center justify-center gap-1">
        <p className="text-sm text-muted-foreground">Having trouble?</p>
        <Link
          className="text-sm font-medium text-foreground underline underline-offset-4"
          href="/storyboard"
        >
          Use backup code
        </Link>
      </div>
    </form>
  );
}

function ValidationOTP() {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (value !== "123456") {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setValue("");
  };

  return (
    <form className="flex w-70 flex-col gap-2" onSubmit={handleSubmit}>
      <Label htmlFor="otp-validation">Verify account</Label>
      <FieldDescription>Hint: The code is 123456</FieldDescription>
      <InputOTP
        aria-describedby={invalid ? "otp-validation-error" : undefined}
        aria-invalid={invalid || undefined}
        id="otp-validation"
        maxLength={6}
        name="code"
        onChange={(next) => {
          setValue(next);
          setInvalid(false);
        }}
        value={value}
      >
        <SixSlots />
      </InputOTP>
      {invalid && (
        <FieldError id="otp-validation-error">
          Invalid code. Please try again.
        </FieldError>
      )}
      <Button disabled={value.length !== 6} type="submit">
        Submit
      </Button>
    </form>
  );
}

function InvalidOTP() {
  const [value, setValue] = useState("12");
  return (
    <div className="flex w-70 flex-col gap-2" data-invalid="true">
      <Label htmlFor="otp-invalid">Verify account</Label>
      <InputOTP
        aria-invalid
        id="otp-invalid"
        maxLength={6}
        onChange={setValue}
        value={value}
      >
        <SixSlots />
      </InputOTP>
      <FieldError>Invalid code. Please try again.</FieldError>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A one-time password input for verification codes and secure authentication.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <div className="flex w-70 flex-col gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="otp-basic">Verify account</Label>
            <p className="text-sm text-muted-foreground">
              We&apos;ve sent a code to a****@gmail.com
            </p>
          </div>
          <InputOTP id="otp-basic" maxLength={6}>
            <SixSlots />
          </InputOTP>
          <Resend />
        </div>
      ),
    },
    {
      name: "Variants",
      description:
        "`primary` (default) has a shadow; `secondary` is lower emphasis, for fields on a surface.",
      render: () => (
        <div className="flex w-70 flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Label htmlFor="otp-primary">Primary variant</Label>
            <InputOTP id="otp-primary" maxLength={6} variant="primary">
              <SixSlots />
            </InputOTP>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="otp-secondary">Secondary variant</Label>
            <InputOTP id="otp-secondary" maxLength={6} variant="secondary">
              <SixSlots />
            </InputOTP>
          </div>
        </div>
      ),
    },
    {
      name: "In surface",
      render: () => (
        <div className="flex w-80 flex-col gap-2 rounded-3xl bg-surface p-6 shadow-surface">
          <div className="flex flex-col gap-1">
            <Label htmlFor="otp-surface">Verify account</Label>
            <p className="text-sm text-muted-foreground">
              We&apos;ve sent a code to a****@gmail.com
            </p>
          </div>
          <InputOTP id="otp-surface" maxLength={6} variant="secondary">
            <SixSlots />
          </InputOTP>
          <Resend />
        </div>
      ),
    },
    {
      name: "Disabled state",
      render: () => (
        <div className="flex w-70 flex-col gap-2" data-disabled="true">
          <Label htmlFor="otp-disabled">Verify account</Label>
          <FieldDescription>
            Code verification is currently disabled
          </FieldDescription>
          <InputOTP disabled id="otp-disabled" maxLength={6}>
            <SixSlots />
          </InputOTP>
        </div>
      ),
    },
    {
      name: "Four digits",
      render: () => (
        <div className="flex w-70 flex-col gap-2">
          <Label htmlFor="otp-four">Enter PIN</Label>
          <InputOTP id="otp-four" maxLength={4}>
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
              <InputOTPSlot index={3} />
            </InputOTPGroup>
          </InputOTP>
        </div>
      ),
    },
    {
      name: "Controlled",
      render: ControlledOTP,
    },
    {
      name: "On complete",
      render: OnCompleteOTP,
    },
    {
      name: "Form example",
      render: FormExampleOTP,
    },
    {
      name: "With pattern",
      render: () => (
        <div className="flex w-70 flex-col gap-2">
          <Label htmlFor="otp-pattern">Enter code (letters only)</Label>
          <FieldDescription>
            Only alphabetic characters are allowed
          </FieldDescription>
          <InputOTP id="otp-pattern" maxLength={6} pattern={ONLY_LETTERS}>
            <SixSlots />
          </InputOTP>
        </div>
      ),
    },
    {
      name: "With validation",
      render: ValidationOTP,
    },
    {
      name: "Invalid",
      render: InvalidOTP,
    },
  ],
};
