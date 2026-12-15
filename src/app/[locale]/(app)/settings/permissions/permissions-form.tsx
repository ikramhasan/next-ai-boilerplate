"use client";

import { PermissionsSection } from "@/components/settings/permissions-section";
import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";

/** Saves to the account through the shared store (`usePermissionMode`). */
export function PermissionsForm({ initial }: { initial: PermissionModeSeed }) {
  return <PermissionsSection initial={initial} />;
}
