import Link from "next/link";
import { Suspense } from "react";
import { getAdminGate } from "@/lib/auth/session";

/*
 * The admin area. PLACEHOLDER markup: the gate and the data are final, the
 * look is not.
 *
 * Nothing here prerenders with data or reveals the area: the static shell
 * is empty (no title, no navigation), and the gate runs per request inside
 * <Suspense>. For anyone who is not an admin the layout adds nothing and
 * the page's own `requireAdmin` answers (sign-in redirect, or the app's
 * ordinary 404); a granted admin without two-factor sees only how to turn
 * it on. Every page and every data function checks
 * again on its own (`requireAdmin`, `assertAdmin`).
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={null}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  const gate = await getAdminGate();
  if (gate.status === "none") {
    // The page itself redirects to sign-in or answers 404 (`requireAdmin`).
    return children;
  }
  if (gate.status === "needs-two-factor") {
    return (
      <main
        className="mx-auto flex max-w-lg flex-col gap-3 p-8"
        data-testid="admin-needs-two-factor"
      >
        <h1 className="font-semibold text-xl">Turn on two-step verification</h1>
        <p className="text-muted-foreground">
          Admin access needs two-step verification on your account. Turn it on
          in your security settings, then come back.
        </p>
        <Link href="/settings/security" className="underline">
          Open security settings
        </Link>
      </main>
    );
  }
  return (
    <div className="flex flex-col gap-6 p-6">
      <nav className="flex flex-wrap gap-4 text-sm" aria-label="Admin">
        <Link href="/admin">Overview</Link>
        <Link href="/admin/users">Users</Link>
        <Link href="/admin/usage">Usage</Link>
        <Link href="/admin/audit">Audit log</Link>
        <Link href="/admin/settings">Settings</Link>
        <Link href="/">Back to the app</Link>
      </nav>
      <main className="flex flex-col gap-4">{children}</main>
    </div>
  );
}
