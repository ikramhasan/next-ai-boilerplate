import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { env } from "@/env";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={2} />}>
      <SignInForm
        googleEnabled={Boolean(
          env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
        )}
      />
    </Suspense>
  );
}
