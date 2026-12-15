import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { userSetting } from "@/db/schema/connection";
import type { ToolPermissionMode } from "./types";

/*
 * The user's choice of whether connection tools' writes ask first. A turn
 * copies it onto its `run` row when it starts, so changing it never
 * changes a run in flight.
 */

/** `ask` unless the user chose otherwise. */
export async function getToolPermissionMode(
  userId: string,
): Promise<ToolPermissionMode> {
  const [row] = await db
    .select({ mode: userSetting.toolPermissionMode })
    .from(userSetting)
    .where(eq(userSetting.userId, userId));
  return row?.mode ?? "ask";
}

export async function setToolPermissionMode(
  userId: string,
  mode: ToolPermissionMode,
): Promise<void> {
  await db
    .insert(userSetting)
    .values({ userId, toolPermissionMode: mode })
    .onConflictDoUpdate({
      target: userSetting.userId,
      set: { toolPermissionMode: mode, updatedAt: sql`now()` },
    });
}
