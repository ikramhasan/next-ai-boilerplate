import {
  type AdminUserActionHandlers,
  AdminUserActions,
  type AdminUserActionTarget,
} from "@/components/admin/admin-user-actions";
import type { StoryFile } from "@/components/storyboard/types";
import type { ActionResult } from "@/lib/auth/action";
import { worstRows } from "@/stories/admin-fixtures";

/*
 * Fake actions: the first call of each asks for the password (as the real
 * server does when the last confirmation is over 10 minutes old); the
 * password "admin" confirms, anything else is wrong. Then they succeed.
 */
function fakeHandlers(): AdminUserActionHandlers {
  let confirmed = false;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 600));
  function sudo<T>(data: T) {
    return async (): Promise<ActionResult<T>> => {
      await wait();
      if (!confirmed) {
        return {
          ok: false,
          status: 403,
          error: "Confirm your password first.",
          code: "reauthenticate",
        };
      }
      return { ok: true, data };
    };
  }
  return {
    banUser: sudo({ sessionsRevoked: 3, turnsStopped: 1 }),
    unbanUser: sudo({ wasBanned: true }),
    revokeUserSessions: sudo({ sessionsRevoked: 2 }),
    setUserSpendCap: async (input) => {
      const capUsd = (input as { capUsd: number | null }).capUsd;
      return sudo({ capNanoUsd: capUsd === null ? null : capUsd * 1e9 })();
    },
    confirmPassword: async ({ password }) => {
      await wait();
      if (password !== "admin") {
        return {
          ok: false,
          status: 400,
          error: "That password is not correct.",
        };
      }
      confirmed = true;
      return { ok: true, data: null };
    },
  };
}

const TARGET: AdminUserActionTarget = {
  id: "01a27465-0000-7000-8000-000000000001",
  name: "Alan Turing",
  email: "alan@bletchley.example",
  banned: false,
  sessions: 3,
  customCapNanoUsd: null,
  defaultCapNanoUsd: 10e9,
};

function Actions({
  target = TARGET,
  disabledReason = null,
}: {
  target?: AdminUserActionTarget;
  disabledReason?: string | null;
}) {
  return (
    <div className="flex w-full justify-end">
      <AdminUserActions
        target={target}
        adminEmail="grace@navy.example"
        disabledReason={disabledReason}
        handlers={fakeHandlers()}
      />
    </div>
  );
}

const worst = worstRows[0];

export const stories: StoryFile = {
  description:
    "What an admin can do to an account, each with a confirmation that says exactly what happens, the password prompt when the server asks for it (type `admin`), and a toast with the outcome. On phones the secondary actions move into a menu.",
  layout: "padded",
  stories: [
    { name: "Active account", render: () => <Actions /> },
    {
      name: "Banned, custom cap",
      render: () => (
        <Actions
          target={{
            ...TARGET,
            banned: true,
            sessions: 0,
            customCapNanoUsd: 25e9,
          }}
        />
      ),
    },
    {
      name: "An admin (disabled)",
      render: () => (
        <Actions disabledReason="Admins can't be banned or limited here. Revoke their admin access with pnpm admin:revoke first." />
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <Actions
          target={{
            ...TARGET,
            name: worst?.name ?? "",
            email: worst?.email ?? "",
            sessions: 1284,
            customCapNanoUsd: 0,
          }}
        />
      ),
    },
    {
      name: "No name",
      render: () => <Actions target={{ ...TARGET, name: "  " }} />,
    },
  ],
};
