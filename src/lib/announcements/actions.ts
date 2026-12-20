"use server";

import { z } from "zod";
import { type ActionResult, runAction } from "@/lib/auth/action";
import { dismissAnnouncement } from "./store";

/** Close the announcement banner for the session's account. */
export async function dismissAnnouncementAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    z.object({ id: z.uuid() }),
    input,
    async (data, user) => {
      await dismissAnnouncement(user.id, data.id);
      return null;
    },
    { rateLimit: { name: "announcement-dismiss", window: 60, max: 30 } },
  );
}
