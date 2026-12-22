"use client";

import { cn } from "cn";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Alert, AlertDescription, AlertIndicator } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";

/** Result every auth form handler resolves with. */
export type SubmitResult =
  { ok: true } | { ok: false; error: string; field?: string };

/** A password field with a show/hide toggle that keeps focus in place. */
export function PasswordInput({
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, "type">) {
  const t = useTranslations("auth.passwordInput");
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        data-replay="hide"
        className={cn("pe-11", className)}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button
        type="button"
        onClick={() => setVisible((value) => !value)}
        aria-label={visible ? t("hide") : t("show")}
        aria-pressed={visible}
        // Keep the caret in the field when toggling with a pointer.
        onMouseDown={(event) => event.preventDefault()}
        className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-e-(--field-radius) text-muted-foreground no-highlight outline-none transition-[color] duration-150 hover:text-foreground focus-visible:focus-ring"
      >
        <span className="relative size-4">
          <EyeIcon
            aria-hidden
            className={cn(
              "absolute inset-0 size-4 transition-[opacity,scale,filter] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
              visible
                ? "scale-25 opacity-0 blur-[4px]"
                : "scale-100 opacity-100",
            )}
          />
          <EyeOffIcon
            aria-hidden
            className={cn(
              "absolute inset-0 size-4 transition-[opacity,scale,filter] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
              visible
                ? "scale-100 opacity-100"
                : "scale-25 opacity-0 blur-[4px]",
            )}
          />
        </span>
      </button>
    </div>
  );
}

const ALERT_VARIANT = {
  error: "destructive",
  success: "success",
  info: "accent",
} as const;

/** The form-level message (errors and notices). Announced politely. */
export function FormMessage({
  tone = "error",
  children,
}: {
  tone?: "error" | "success" | "info";
  children: ReactNode;
}) {
  return (
    <Alert
      variant={ALERT_VARIANT[tone]}
      role={tone === "error" ? "alert" : "status"}
      aria-live="polite"
      className="starting:opacity-0 transition-opacity duration-150 motion-reduce:transition-none"
    >
      <AlertIndicator />
      <AlertDescription className="text-foreground">
        {children}
      </AlertDescription>
    </Alert>
  );
}

/**
 * A stand-in for the Turnstile widget in stories and tests: same footprint,
 * no network.
 */
export function CaptchaPlaceholder() {
  const t = useTranslations("auth.common");
  return (
    <div className="flex h-[65px] w-full items-center gap-3 rounded-xl bg-surface-secondary px-4 text-muted-foreground text-sm">
      <span className="size-5 rounded-md bg-success/80" aria-hidden />
      {t("captchaPassed")}
    </div>
  );
}
