"use client";

import { useEffect } from "react";
import "./globals.css";

// Replaces the root layout when it fails, so it must render its own
// <html>/<body> and cannot rely on providers, fonts, or the theme script.
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    // Replace with your error reporting service (Sentry, PostHog, …).
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="font-semibold text-2xl tracking-tight">
          Something went wrong
        </h1>
        <button
          type="button"
          className="rounded-lg border px-3 py-1.5 text-sm"
          onClick={() => retry()}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
