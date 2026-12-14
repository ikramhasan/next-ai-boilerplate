import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { readAppSettings } from "@/lib/admin/enforcement";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = { title: "Create your account" };

export default function SignUpPage() {
  return (
    <>
      <Suspense fallback={null}>
        <SignupsClosedNotice />
      </Suspense>
      <SignUpForm />
    </>
  );
}

/**
 * Says so up front when an admin closed sign-ups (read per request). The
 * server refuses the sign-up either way (`/api/sign-up`, Better Auth).
 */
async function SignupsClosedNotice() {
  await connection();
  const { signupsEnabled } = await readAppSettings();
  if (signupsEnabled) {
    return null;
  }
  return (
    <Alert variant="warning" className="mb-4" data-testid="signups-closed">
      <AlertTitle>Sign-ups are closed</AlertTitle>
      <AlertDescription>
        New accounts cannot be created right now. Try again later.
      </AlertDescription>
    </Alert>
  );
}
