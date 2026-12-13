import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { CheckEmailForm } from "./check-email-form";

export const metadata: Metadata = { title: "Check your inbox" };

export default function CheckEmailPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={1} />}>
      <CheckEmailForm />
    </Suspense>
  );
}
