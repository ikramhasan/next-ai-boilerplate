"use client";

import { LogOutIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { signOut } from "@/lib/auth/actions";
import { SIGN_IN_PATH } from "@/lib/auth/config";

/**
 * Signs out of this device and lands on /sign-in with a full page load, so
 * nothing from the signed-in pages stays in the client router's cache (Next
 * keeps visited routes alive in hidden React Activity boundaries). Drop it
 * into any signed-in shell.
 */
export function SignOutButton(props: ComponentProps<typeof Button>) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await signOut();
        } finally {
          window.location.replace(SIGN_IN_PATH);
        }
      }}
      {...props}
    >
      {pending ? <Spinner /> : <LogOutIcon />}
      Sign out
    </Button>
  );
}
