import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { SignedInHome } from "@/components/auth/signed-in-home";
import { Spinner } from "@/components/ui/spinner";
import { requireUser } from "@/lib/auth/session";

/*
 * The signed-in home, a placeholder for the app shell and chat. Anonymous
 * visitors are bounced to /sign-in by the proxy (optimistically) and by
 * `requireUser()` (authoritatively).
 */
export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      }
    >
      <Home />
    </Suspense>
  );
}

async function Home() {
  const user = await requireUser("/");
  return <SignedInHome user={user} signOut={<SignOutButton />} />;
}
