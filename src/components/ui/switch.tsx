"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "cn";

// HeroUI switch: a rounded track with a wide (1.375:1) thumb. The thumb slides
// with `inset-inline-start` over 300ms on the fluid ease-out curve, and the
// track crossfades its color over 250ms. Hover and press soften the track.
// Children render inside the thumb (for an icon).
function Switch({
  className,
  size = "default",
  children,
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default" | "lg";
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative flex shrink-0 items-center overflow-hidden bg-default outline-none no-highlight [transition:background-color_250ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] select-none motion-reduce:transition-none",
        "data-[size=default]:h-5 data-[size=default]:w-10 data-[size=default]:rounded-xl data-[size=lg]:h-6 data-[size=lg]:w-12 data-[size=lg]:rounded-xl data-[size=sm]:h-4 data-[size=sm]:w-8 data-[size=sm]:rounded-lg",
        "hover:bg-default/80 active:bg-default/80 group-hover/field:bg-default/80 focus-visible:focus-ring",
        "data-checked:bg-primary data-checked:hover:bg-primary-hover data-checked:active:bg-primary-hover data-checked:group-hover/field:bg-primary-hover",
        "aria-invalid:invalid-field-ring data-invalid:invalid-field-ring data-disabled:status-disabled",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none relative start-0 ms-0.5 flex origin-center transform-gpu bg-white text-black shadow-field [transition:inset-inline-start_300ms_var(--ease-out-fluid),background-color_200ms_var(--ease-out)] motion-reduce:transition-none",
          "group-data-[size=default]/switch:h-4 group-data-[size=default]/switch:w-5.5 group-data-[size=default]/switch:rounded-lg group-data-[size=default]/switch:data-checked:start-[calc(100%-1.375rem-var(--spacing))]",
          "group-data-[size=sm]/switch:h-3 group-data-[size=sm]/switch:w-[1.03125rem] group-data-[size=sm]/switch:rounded-md group-data-[size=sm]/switch:data-checked:start-[calc(100%-1.03125rem-var(--spacing))]",
          "group-data-[size=lg]/switch:h-5 group-data-[size=lg]/switch:w-[1.71875rem] group-data-[size=lg]/switch:rounded-xl group-data-[size=lg]/switch:data-checked:start-[calc(100%-1.71875rem-var(--spacing))]",
          "data-unchecked:data-disabled:bg-default-foreground/20 data-checked:bg-primary-foreground data-checked:text-primary data-checked:shadow-[0_0_5px_0_rgb(0_0_0/0.02),0_2px_10px_0_rgb(0_0_0/0.06),0_0_1px_0_rgb(0_0_0/0.3)] data-checked:data-disabled:opacity-40",
          "[&>*]:flex [&>*]:size-full [&>*]:items-center [&>*]:justify-center",
        )}
      >
        {children}
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  );
}

export { Switch };
