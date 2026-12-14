import "server-only";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { type AppSettings, readAppSettings } from "./enforcement";

export interface AdminAppSettings extends AppSettings {
  /**
   * Pausing chat stops new turns for everyone, admins included (turns
   * already running finish). Always true; here so the UI can say so.
   */
  chatPauseAppliesToAdmins: true;
}

/** The app switches, as of this request. */
export async function getAppSettings(
  admin: AdminContext,
): Promise<AdminAppSettings> {
  assertAdmin(admin);
  return { ...(await readAppSettings()), chatPauseAppliesToAdmins: true };
}
