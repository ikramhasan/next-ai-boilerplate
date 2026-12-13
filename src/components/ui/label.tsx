"use client";

import { cn } from "cn";
import type * as React from "react";

// HeroUI label: 14px medium foreground. `required` adds a danger asterisk.
// Inside a field marked `data-invalid` (or an `aria-invalid` control wrapper)
// it turns danger; inside a `data-disabled` field, or after a disabled peer,
// it dims like a disabled control.
function Label({
  className,
  required,
  ...props
}: React.ComponentProps<"label"> & { required?: boolean }) {
  return (
    <label
      data-slot="label"
      data-required={required || undefined}
      className={cn(
        "flex items-center gap-2 text-sm font-medium text-foreground select-none group-data-[disabled=true]:status-disabled peer-disabled:status-disabled in-data-[disabled=true]:status-disabled in-data-[invalid=true]:text-danger in-aria-invalid:text-danger data-required:after:-ms-1.5 data-required:after:text-danger data-required:after:content-['*']",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
