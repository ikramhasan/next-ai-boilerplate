import { AdminLimits, AdminList } from "@/components/admin/admin-settings";
import {
  AdminSwitches,
  type AdminSwitchHandlers,
} from "@/components/admin/admin-switches";
import type { StoryFile } from "@/components/storyboard/types";
import type { ActionResult } from "@/lib/auth/action";
import { ADMIN_NOW, demoRows, worstRows } from "@/stories/admin-fixtures";

/** The first flip asks for the password (`admin`), like the real server. */
function fakeHandlers(): AdminSwitchHandlers {
  let confirmed = false;
  const flip = async (
    input: unknown,
  ): Promise<ActionResult<{ enabled: boolean }>> => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (!confirmed) {
      return {
        ok: false,
        status: 403,
        error: "Confirm your password first.",
        code: "reauthenticate",
      };
    }
    return {
      ok: true,
      data: { enabled: (input as { enabled: boolean }).enabled },
    };
  };
  return {
    setSignupsEnabled: flip,
    setChatEnabled: flip,
    confirmPassword: async ({ password }) => {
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

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="flex w-full max-w-3xl flex-col gap-3">{children}</div>;
}

const admins = [
  ...demoRows.filter((row) => row.admin),
  ...worstRows.slice(0, 2),
  demoRows[3],
].filter((row) => row !== undefined);

export const stories: StoryFile = {
  description:
    "The admin settings: the two app switches (each confirms with a plain statement of its effect, then asks for the password; type `admin`), the limits the chat enforces (read-only), and who the admins are.",
  layout: "padded",
  stories: [
    {
      name: "Switches on",
      render: () => (
        <Frame>
          <AdminSwitches
            signupsEnabled
            chatEnabled
            updatedAt={null}
            handlers={fakeHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Switches off",
      render: () => (
        <Frame>
          <AdminSwitches
            signupsEnabled={false}
            chatEnabled={false}
            updatedAt={ADMIN_NOW}
            handlers={fakeHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Limits",
      render: () => (
        <Frame>
          <AdminLimits />
        </Frame>
      ),
    },
    {
      name: "Admins",
      render: () => (
        <Frame>
          <AdminList
            admins={admins}
            total={61}
            currentUserId={demoRows[1]?.id ?? ""}
          />
        </Frame>
      ),
    },
  ],
};
