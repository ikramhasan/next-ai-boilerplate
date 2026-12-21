"use client";

import { useEffect } from "react";
import { wipeLocalData } from "@/lib/sync/client/wipe";

/**
 * Removes what an earlier session left on this device (the local replica,
 * unsent text, the session facts copy) on the pages where a session
 * begins. Signing out wipes too, but a session that simply expired never
 * ran that: without this, the next person to sign in here would see the
 * previous account's list and unsent text until the first pull named them.
 * Other tabs are not told: one still signed in keeps its memory and
 * fetches again.
 */
export function ForgetDevice() {
  useEffect(() => {
    void wipeLocalData();
  }, []);
  return null;
}
