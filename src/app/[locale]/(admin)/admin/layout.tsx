import { cookies } from "next/headers";
import { Suspense } from "react";
import { AdminNeedsTwoFactor } from "@/components/admin/admin-needs-two-factor";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminMessagesProvider } from "@/components/admin-messages-provider";
import { countOpenShareReports } from "@/lib/admin/share-reports";
import { getAdminGate } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";

/*
 * The admin area's frame.
 *
 * Nothing here prerenders with data or reveals the area: the static shell
 * is empty (no title, no navigation), and the gate runs per request inside
 * <Suspense>. For anyone who is not an admin the layout adds nothing and
 * the page's own `requireAdmin` answers (sign-in redirect, or the app's
 * ordinary 404); a granted admin without two-factor sees only how to turn
 * it on; an admin without a passkey check on this session in the last 15
 * minutes gets no shell, and the page sends them to the check
 * (`/admin/verify`). Only an admin with a recent check gets the shell (its
 * navigation, their name), and every page and every data function checks
 * again on its own (`requireAdmin`, `assertAdmin`).
 */
export default function AdminLayout({
  children,
}: LayoutProps<"/[locale]/admin">) {
  return (
    <Suspense fallback={null}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

/** Left out of session recordings, in the moment before they stop too. */
function AdminGate({ children }: { children: React.ReactNode }) {
  return (
    <div className="contents" data-replay="block">
      <GatedAdmin>{children}</GatedAdmin>
    </div>
  );
}

async function GatedAdmin({ children }: { children: React.ReactNode }) {
  const gate = await getAdminGate();
  if (gate.status === "none") {
    // The page itself redirects to sign-in or answers 404 (`requireAdmin`).
    return children;
  }
  if (gate.status === "needs-two-factor") {
    return (
      <AdminMessagesProvider>
        <AdminNeedsTwoFactor />
      </AdminMessagesProvider>
    );
  }
  if (gate.status === "needs-passkey" || gate.status === "needs-verification") {
    // No shell: the page sends the admin to the passkey check
    // (`requireAdmin` → /admin/verify), which renders it here.
    return <AdminMessagesProvider>{children}</AdminMessagesProvider>;
  }
  const { user } = gate.admin;
  // The sidebar's collapsed state, as the app shell remembers it.
  const jar = await cookies();
  // The admin UI's text, after the gate: no one else's page carries it.
  return (
    <AdminMessagesProvider>
      <AdminShell
        user={{ name: user.name, email: user.email, image: user.image }}
        billing={billingEnabled()}
        openReports={await countOpenShareReports(gate.admin)}
        defaultOpen={jar.get("sidebar_state")?.value !== "false"}
      >
        {children}
      </AdminShell>
    </AdminMessagesProvider>
  );
}
