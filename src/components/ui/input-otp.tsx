"use client";

import { cn } from "cn";
import { OTPInput, OTPInputContext } from "input-otp";
import * as React from "react";

type InputOTPVariant = "primary" | "secondary";

const InputOTPStyleContext = React.createContext<{
  variant: InputOTPVariant;
  invalid: boolean;
}>({ variant: "primary", invalid: false });

// HeroUI InputOTP: standalone field slots (fill, hairline shadow ring, 12px
// radius) that share the row width, 8px apart. A typed character rises in
// (`slot-value-in`); the active slot takes the field focus ring and a blinking
// caret. `aria-invalid` on the root outlines every slot in danger.
function InputOTP({
  className,
  containerClassName,
  variant = "primary",
  ...props
}: React.ComponentProps<typeof OTPInput> & {
  containerClassName?: string;
  variant?: InputOTPVariant;
}) {
  const invalid =
    props["aria-invalid"] === true || props["aria-invalid"] === "true";

  return (
    <InputOTPStyleContext value={{ variant, invalid }}>
      <OTPInput
        data-slot="input-otp"
        containerClassName={cn(
          "cn-input-otp group/input-otp relative flex w-full items-center gap-2",
          containerClassName,
        )}
        spellCheck={false}
        className={cn("disabled:cursor-not-allowed", className)}
        {...props}
      />
    </InputOTPStyleContext>
  );
}

function InputOTPGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-group"
      className={cn("flex min-w-0 items-center gap-2", className)}
      {...props}
    />
  );
}

function InputOTPSlot({
  index,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  index: number;
}) {
  const inputOTPContext = React.useContext(OTPInputContext);
  const { variant, invalid } = React.useContext(InputOTPStyleContext);
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      // A code: masked in session recordings.
      data-replay="hide"
      data-active={isActive}
      data-filled={char != null}
      data-invalid={invalid || undefined}
      className={cn(
        "relative flex h-10 w-9.5 min-w-0 flex-1 items-center justify-center rounded-(--field-radius) text-sm font-semibold text-field-foreground outline-none [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] group-has-disabled/input-otp:status-disabled data-[active=true]:z-10 data-[active=true]:focus-field-ring motion-reduce:transition-none",
        variant === "secondary"
          ? "bg-fill hover:bg-fill-hover data-[active=true]:bg-fill data-[filled=true]:bg-fill"
          : "bg-field shadow-(--field-shadow) hover:bg-field-hover data-[active=true]:bg-field-focus data-[filled=true]:bg-field-focus",
        "aria-invalid:outline-1 aria-invalid:outline-danger aria-invalid:outline-solid data-invalid:outline-1 data-invalid:outline-danger data-invalid:outline-solid",
        className,
      )}
      {...props}
    >
      {char != null && (
        <span
          data-slot="input-otp-slot-value"
          className="origin-bottom animate-[slot-value-in_250ms_var(--ease-smooth)_both] text-lg leading-6 tracking-[-0.27px] motion-reduce:animate-none"
        >
          {char}
        </span>
      )}
      {hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-4 w-0.5 animate-caret-blink rounded-sm bg-field-placeholder" />
        </div>
      )}
    </div>
  );
}

function InputOTPSeparator({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-separator"
      role="separator"
      className={cn("h-0.5 w-1.5 shrink-0 rounded-sm bg-separator", className)}
      {...props}
    />
  );
}

export { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot };
