import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { resumeHook } from "workflow/api";
import { db } from "@/db/client";
import {
  admin as adminTable,
  appSetting,
  userBan,
  userLimit,
} from "@/db/schema/admin";
import { session, user } from "@/db/schema/auth";
import { chat } from "@/db/schema/chat";
import { type ChatControl, chatHookToken } from "@/lib/ai/chat/control";
import { ActionError } from "@/lib/auth/action";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { insertAdminEvent, requestOrigin } from "./audit";

/*
 * The changes admins can make. Each one: checks the admin context, locks
 * and checks the target account, makes the change and writes its
 * `admin_event` row in one transaction, then does what cannot be undone
 * by a rollback (stopping running turns) after the commit.
 *
 * An admin can never act on themselves or on another admin (an admin is
 * revoked with the CLI first). Nothing here reads or writes the `admin`
 * table except to check it.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The target, locked for this transaction (the CLI's grant takes the same
 * lock, so a grant and a ban cannot interleave). Refuses self and admins.
 */
async function lockTarget(
  tx: Transaction,
  admin: AdminContext,
  userId: string,
): Promise<{ id: string; email: string }> {
  const [target] = await tx
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .for("update");
  if (!target) {
    throw new ActionError(404, "That user does not exist.");
  }
  if (target.id === admin.user.id) {
    throw new ActionError(400, "You cannot do this to your own account.");
  }
  const [granted] = await tx
    .select({ userId: adminTable.userId })
    .from(adminTable)
    .where(eq(adminTable.userId, target.id));
  if (granted) {
    throw new ActionError(
      403,
      "Admins cannot be changed here. Revoke their admin access with the CLI first.",
    );
  }
  return target;
}

/**
 * Stop every turn of the user that is streaming right now, through the
 * same hook as the stop button. Best effort: a run the stop misses fails
 * its next model or tool step (`waitForActiveRun`).
 */
async function stopUserTurns(userId: string): Promise<number> {
  const running = await db
    .select({ id: chat.id, runId: chat.activeRunId })
    .from(chat)
    .where(and(eq(chat.userId, userId), isNotNull(chat.activeRunId)));
  let stopped = 0;
  for (const entry of running) {
    if (!entry.runId) {
      continue;
    }
    try {
      await resumeHook<ChatControl>(chatHookToken(entry.id), {
        type: "stop",
        runId: entry.runId,
      });
      stopped += 1;
    } catch (error) {
      // The run ended between the read and the stop.
      console.info("[admin] stop found no run", entry.runId, error);
    }
  }
  return stopped;
}

export interface BanInput {
  userId: string;
  /** Shown to admins only. */
  reason: string;
  /** Null: until lifted. */
  expiresAt: Date | null;
}

/**
 * Suspend an account: the ban row, every session deleted, its running
 * turns stopped. From then on it cannot sign in by any method, start a
 * turn, or have a running turn call the model.
 */
export async function banUser(
  admin: AdminContext,
  input: BanInput,
): Promise<{ sessionsRevoked: number; turnsStopped: number }> {
  assertAdmin(admin);
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
    throw new ActionError(400, "The end of the ban must be in the future.");
  }
  const origin = await requestOrigin();
  const revoked = await db.transaction(async (tx) => {
    const target = await lockTarget(tx, admin, input.userId);
    const values = {
      reason: input.reason,
      bannedBy: admin.user.id,
      createdAt: new Date(),
      expiresAt: input.expiresAt,
    };
    await tx
      .insert(userBan)
      .values({ userId: target.id, ...values })
      .onConflictDoUpdate({ target: userBan.userId, set: values });
    const sessions = await tx
      .delete(session)
      .where(eq(session.userId, target.id))
      .returning({ id: session.id });
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "user.ban",
      target,
      details: {
        reason: input.reason,
        expiresAt: input.expiresAt?.toISOString() ?? null,
        sessionsRevoked: sessions.length,
      },
    });
    return sessions.length;
  });
  // Once more after the commit: a sign-in that checked for a ban before
  // this commit could have inserted its session after the delete above.
  // Every session inserted from now on sees the ban (the session-create
  // hooks in auth.ts check before and after the insert).
  const late = await db
    .delete(session)
    .where(eq(session.userId, input.userId))
    .returning({ id: session.id });
  const turnsStopped = await stopUserTurns(input.userId);
  return { sessionsRevoked: revoked + late.length, turnsStopped };
}

/** Lift a ban (an expired one too). The user signs in again. */
export async function unbanUser(
  admin: AdminContext,
  input: { userId: string },
): Promise<{ wasBanned: boolean }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, admin, input.userId);
    const removed = await tx
      .delete(userBan)
      .where(eq(userBan.userId, target.id))
      .returning({ userId: userBan.userId });
    // A banned account has no sessions; should one have slipped past the
    // ban, it must not come back to life with the unban.
    await tx.delete(session).where(eq(session.userId, target.id));
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "user.unban",
      target,
      details: { wasBanned: removed.length > 0 },
    });
    return { wasBanned: removed.length > 0 };
  });
}

/**
 * Sign the user out everywhere. Their running turns go on (they finish and
 * are saved); ban the account to stop those too.
 */
export async function revokeUserSessions(
  admin: AdminContext,
  input: { userId: string },
): Promise<{ sessionsRevoked: number }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const revoked = await db.transaction(async (tx) => {
    const target = await lockTarget(tx, admin, input.userId);
    const sessions = await tx
      .delete(session)
      .where(eq(session.userId, target.id))
      .returning({ id: session.id });
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "user.revoke_sessions",
      target,
      details: { sessionsRevoked: sessions.length },
    });
    return sessions.length;
  });
  return { sessionsRevoked: revoked };
}

/**
 * The user's own daily spend cap in nano-dollars (0: cannot spend), or
 * null to go back to the default (`DAILY_SPEND_CAP_NANO_USD`).
 */
export async function setUserSpendCap(
  admin: AdminContext,
  input: { userId: string; capNanoUsd: number | null },
): Promise<{ capNanoUsd: number | null }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, admin, input.userId);
    const [previous] = await tx
      .select({ cap: userLimit.dailySpendCapNanoUsd })
      .from(userLimit)
      .where(eq(userLimit.userId, target.id));
    if (input.capNanoUsd === null) {
      await tx.delete(userLimit).where(eq(userLimit.userId, target.id));
    } else {
      const values = {
        dailySpendCapNanoUsd: input.capNanoUsd,
        updatedBy: admin.user.id,
        updatedAt: new Date(),
      };
      await tx
        .insert(userLimit)
        .values({ userId: target.id, ...values })
        .onConflictDoUpdate({ target: userLimit.userId, set: values });
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "user.spend_cap",
      target,
      details: {
        previousCapNanoUsd: previous?.cap ?? null,
        capNanoUsd: input.capNanoUsd,
      },
    });
    return { capNanoUsd: input.capNanoUsd };
  });
}

/** Flip one app switch; read per request by everything it gates. */
export async function setAppSwitch(
  admin: AdminContext,
  input: { name: "signupsEnabled" | "chatEnabled"; enabled: boolean },
): Promise<{ enabled: boolean }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    const now = new Date();
    // Taken under the row lock so concurrent flips record honest
    // "previous" values.
    await tx
      .insert(appSetting)
      .values({ id: true })
      .onConflictDoNothing({ target: appSetting.id });
    const [previous] = await tx
      .select()
      .from(appSetting)
      .where(eq(appSetting.id, true))
      .for("update");
    await tx
      .update(appSetting)
      .set({
        [input.name]: input.enabled,
        updatedBy: admin.user.id,
        updatedAt: now,
      })
      .where(eq(appSetting.id, true));
    await insertAdminEvent(tx, {
      admin,
      origin,
      action:
        input.name === "signupsEnabled"
          ? "settings.signups_enabled"
          : "settings.chat_enabled",
      details: {
        previous: previous?.[input.name] ?? true,
        enabled: input.enabled,
      },
    });
    return { enabled: input.enabled };
  });
}
