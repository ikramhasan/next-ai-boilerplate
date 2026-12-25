import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  IDLE,
  ShareDialogContent,
  type ShareDialogContentProps,
  type ShareDialogLoad,
  type ShareDialogPending,
  ShareDialogView,
} from "@/components/share/share-dialog-view";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import type { ChatShareState } from "@/lib/sharing/types";
import { FIXTURE_NOW } from "@/stories/fixtures/chat-fixtures";
import {
  SHARE_URL,
  SHARED_EMAIL_FAILED,
  SHARED_FULL,
  SHARED_OUTDATED,
  SHARED_PUBLIC,
  SHARED_REMOVED,
  SHARED_RESTRICTED,
} from "@/stories/fixtures/share-fixtures";

const TITLE = "Quarterly planning notes";
const LONG_TITLE =
  "A remarkably long conversation title that keeps going well past the width of the dialog, right up to the 120 character cap";

const NOOP = {
  onInvite: () => Promise.resolve(true),
  onRemove: () => undefined,
  onSetPublic: () => undefined,
  onUpdateSnapshot: () => undefined,
  onStopSharing: () => undefined,
  onRetry: () => undefined,
};

/** The dialog's surface without the modal, so many states fit on a page. */
function Panel({
  title,
  ...props
}: Partial<ShareDialogContentProps> & {
  title: string | null;
  load: ShareDialogLoad;
}) {
  const t = useTranslations("sharing");
  return (
    <div className="flex w-full max-w-md flex-col gap-5 rounded-3xl bg-overlay p-6 text-sm text-overlay-foreground shadow-overlay">
      <h2 className="flex min-w-0 pe-8 font-heading text-base font-medium whitespace-pre text-foreground">
        {t.rich("dialog.title", {
          title: title ?? t("untitled"),
          name: (chunks) => <span className="min-w-0 truncate">{chunks}</span>,
        })}
      </h2>
      <ShareDialogContent {...NOOP} {...props} />
    </div>
  );
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Actions that answer after a moment, like the server would. */
function useFakeShare(initial: ChatShareState | null, publicLinks = true) {
  const [share, setShare] = useState(initial);
  const [pending, setPending] = useState<ShareDialogPending>(IDLE);
  const busy = (patch: Partial<ShareDialogPending>) =>
    setPending((current) => ({ ...current, ...patch }));
  const now = new Date(FIXTURE_NOW).toISOString();
  const base: ChatShareState = share ?? {
    shareId: "story",
    url: SHARE_URL,
    isPublic: false,
    snapshotAt: now,
    outdated: false,
    recipients: [],
    removed: false,
  };
  const props: ShareDialogContentProps = {
    load: { status: "ready", share, publicLinks },
    pending,
    onRetry: () => undefined,
    onInvite: async (emails) => {
      busy({ invite: true });
      await wait(900);
      setShare({
        ...base,
        recipients: [
          ...base.recipients,
          ...emails.map((email) => ({ email, invitedAt: now, emailed: true })),
        ],
      });
      busy({ invite: false });
      return true;
    },
    onRemove: async (email) => {
      busy({ removing: [email] });
      await wait(700);
      setShare({
        ...base,
        recipients: base.recipients.filter((entry) => entry.email !== email),
      });
      busy({ removing: [] });
    },
    onSetPublic: async (isPublic) => {
      busy({ access: true, publicTarget: isPublic });
      await wait(700);
      setShare({ ...base, isPublic });
      busy({ access: false, publicTarget: null });
    },
    onUpdateSnapshot: async () => {
      busy({ update: true });
      await wait(900);
      setShare({ ...base, outdated: false, snapshotAt: now });
      busy({ update: false });
    },
    onStopSharing: async () => {
      busy({ stop: true });
      await wait(700);
      setShare(null);
      busy({ stop: false });
    },
  };
  return props;
}

function Interactive({
  initial,
  publicLinks,
}: {
  initial: ChatShareState | null;
  publicLinks?: boolean;
}) {
  const props = useFakeShare(initial, publicLinks);
  return <Panel title={TITLE} {...props} />;
}

/** A failed change, a refusal from the server, a failed load. */
function Errors() {
  const t = useTranslations("sharing");
  return (
    <div className="flex flex-col gap-6">
      <Panel
        title={TITLE}
        load={{ status: "ready", share: SHARED_RESTRICTED, publicLinks: true }}
        status={{ tone: "error", text: t("outcomes.accessFailed") }}
      />
      <Panel
        title={TITLE}
        load={{ status: "ready", share: null, publicLinks: true }}
        inviteError={t("errors.busy")}
      />
      <Panel title={TITLE} load={{ status: "error" }} />
    </div>
  );
}

function InDialog() {
  const [open, setOpen] = useState(false);
  const props = useFakeShare(SHARED_FULL);
  return (
    <div className="flex flex-col items-center gap-3">
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Share chat
      </Button>
      <ShareDialogView
        open={open}
        onOpenChange={setOpen}
        title={TITLE}
        {...props}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Sharing a chat: invite people by email (typed or pasted lists become chips; invalid ones are marked), see and remove who has access, choose invited people only or anyone with the link, update an outdated snapshot, copy the link, stop sharing. Text appears only when something must be fixed. Presentational; the container loads the share and runs the actions.",
  layout: "padded",
  stories: [
    {
      name: "Not shared",
      description:
        "Inviting someone or choosing “Anyone with the link” shares it.",
      render: () => <Interactive initial={null} />,
    },
    {
      name: "Invited people",
      render: () => <Interactive initial={SHARED_RESTRICTED} />,
    },
    {
      name: "Anyone with the link",
      render: () => <Interactive initial={SHARED_PUBLIC} />,
    },
    {
      name: "Public links turned off",
      description:
        "An admin switched them off: a public chat says so and can be made invited-only; no chat can be made public.",
      render: () => (
        <div className="flex flex-col gap-6">
          <Interactive initial={SHARED_PUBLIC} publicLinks={false} />
          <Interactive initial={null} publicLinks={false} />
        </div>
      ),
    },
    {
      name: "Removed by an admin",
      render: () => <Interactive initial={SHARED_REMOVED} />,
    },
    {
      name: "Outdated snapshot",
      description: "Messages were added after it was shared.",
      render: () => <Interactive initial={SHARED_OUTDATED} />,
    },
    {
      name: "Email not sent",
      description:
        "Two invitations could not be emailed: a warning on their rows, with a tooltip.",
      render: () => (
        <Panel
          title={TITLE}
          load={{
            status: "ready",
            share: SHARED_EMAIL_FAILED,
            publicLinks: true,
          }}
        />
      ),
    },
    {
      name: "Invalid address",
      description:
        "An invalid chip is marked; one line says what to do. Select it to edit it.",
      render: () => (
        <Panel
          title={TITLE}
          load={{
            status: "ready",
            share: SHARED_RESTRICTED,
            publicLinks: true,
          }}
          initialChips={[
            { email: "ada@example.com", status: "valid" },
            { email: "grace@example", status: "invalid" },
          ]}
        />
      ),
    },
    {
      name: "Errors",
      description:
        "A failed change (the status line), the server refusing an invitation, a failed load.",
      render: () => <Errors />,
    },
    {
      name: "Clipboard unavailable",
      description:
        "Only when copying fails: the link, selected, and one line on how to copy it.",
      render: () => (
        <Panel
          title={TITLE}
          load={{ status: "ready", share: SHARED_PUBLIC, publicLinks: true }}
          initialCopyFailed
        />
      ),
    },
    {
      name: "Pending",
      description: "Each control shows its own progress.",
      render: () => (
        <Panel
          title={TITLE}
          load={{ status: "ready", share: SHARED_OUTDATED, publicLinks: true }}
          pending={{
            invite: true,
            access: true,
            update: true,
            stop: true,
            removing: ["alan@example.org"],
            publicTarget: true,
          }}
          initialChips={[
            { email: "ada@example.com", status: "valid" },
            { email: "charles.babbage@example.co.uk", status: "valid" },
          ]}
        />
      ),
    },
    {
      name: "Loading",
      description: "Shaped like the content the list says to expect.",
      render: () => (
        <div className="flex flex-col gap-6">
          <Panel title={TITLE} load={{ status: "loading", shared: false }} />
          <Panel title={TITLE} load={{ status: "loading", shared: true }} />
        </div>
      ),
    },
    {
      name: "Worst case",
      description:
        "50 people (the limit; the list scrolls), a 254-character address, a 120-character title, some emails not sent, an untitled chat.",
      render: () => (
        <div className="flex flex-col gap-6">
          <Panel
            title={LONG_TITLE}
            load={{ status: "ready", share: SHARED_FULL, publicLinks: true }}
            initialChips={[
              {
                email:
                  "bartholomew.fitzgerald-wisniewska.kowalczyk@northwind-industries-holdings-emea.example.com",
                status: "valid",
              },
              { email: "jo@x.io", status: "valid" },
            ]}
          />
          <Panel
            title={null}
            load={{ status: "ready", share: null, publicLinks: true }}
          />
        </div>
      ),
    },
    {
      name: "In a dialog",
      description:
        "The real dialog: a bottom sheet on phones. 50 people scroll inside it.",
      render: InDialog,
    },
  ],
};
