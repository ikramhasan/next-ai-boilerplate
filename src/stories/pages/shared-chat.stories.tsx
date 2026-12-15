import { SharedChatSkeleton } from "@/components/share/shared-chat-skeleton";
import { SharedChatUnavailable } from "@/components/share/shared-chat-unavailable";
import { SharedChatView } from "@/components/share/shared-chat-view";
import type { StoryFile } from "@/components/storyboard/types";
import {
  SHARED_CONNECTIONS,
  SHARED_INVITED,
  SHARED_LONG,
  SHARED_OWNER,
  SHARED_PUBLIC,
  SHARED_STOPPED,
  SHARED_TOOLS,
  SHARED_UNTITLED_EMPTY,
  SHARED_WAITING_ANSWER,
  SHARED_WAITING_APPROVAL,
  SHARED_WAITING_PERMISSION,
  SHARED_WEB,
  SHARED_WORST_CASE,
} from "@/stories/fixtures/shared-chat-fixtures";

export const stories: StoryFile = {
  description:
    "A shared chat (`/share/<id>`): a read-only snapshot outside the app shell. Messages come through the real sanitiser, so what you see is what a viewer's browser receives. Switch the viewport to Mobile for phones.",
  layout: "fullscreen",
  stories: [
    {
      name: "Public, signed out",
      description:
        "Anyone with the link: no owner's name, and Sign in comes back here.",
      render: () => <SharedChatView chat={SHARED_PUBLIC} signedIn={false} />,
    },
    {
      name: "Invited",
      description:
        "Signed in with an invited address: who shared it, and a way into the app.",
      render: () => <SharedChatView chat={SHARED_INVITED} signedIn />,
    },
    {
      name: "Owner",
      description:
        "The owner opening their own link: “Shared by you”, and Open chat.",
      render: () => <SharedChatView chat={SHARED_OWNER} signedIn />,
    },
    {
      name: "Long, with images and documents",
      description:
        "Images open in the preview; documents are chips without a link (viewers never download them).",
      render: () => <SharedChatView chat={SHARED_LONG} signedIn />,
    },
    {
      name: "Tools, settled",
      description:
        "Background tools in the thinking block, a sent note, a declined note and answered questions, in the viewer's wording.",
      render: () => <SharedChatView chat={SHARED_TOOLS} signedIn />,
    },
    {
      name: "Web search",
      description:
        "Searches and a page read in the thinking block, and the answer's Sources: queries, addresses and titles only.",
      render: () => <SharedChatView chat={SHARED_WEB} signedIn={false} />,
    },
    {
      name: "Connections",
      description:
        "A Connect card without controls or live status, and an action that ran in a connected app: apps and actions only, never arguments or results.",
      render: () => <SharedChatView chat={SHARED_CONNECTIONS} signedIn />,
    },
    {
      name: "Waiting for approval",
      render: () => <SharedChatView chat={SHARED_WAITING_APPROVAL} signedIn />,
    },
    {
      name: "Waiting for permission",
      render: () => (
        <SharedChatView chat={SHARED_WAITING_PERMISSION} signedIn />
      ),
    },
    {
      name: "Waiting for an answer",
      render: () => <SharedChatView chat={SHARED_WAITING_ANSWER} signedIn />,
    },
    {
      name: "Stopped and failed",
      render: () => <SharedChatView chat={SHARED_STOPPED} signedIn />,
    },
    {
      name: "Worst case",
      description:
        "A long title and name, unbreakable strings, a huge code block, non-Latin text.",
      render: () => (
        <SharedChatView chat={SHARED_WORST_CASE} signedIn={false} />
      ),
    },
    {
      name: "Empty snapshot",
      render: () => <SharedChatView chat={SHARED_UNTITLED_EMPTY} signedIn />,
    },
    {
      name: "Loading",
      render: () => <SharedChatSkeleton />,
    },
    {
      name: "Not available",
      description:
        "Signed in without access, or a missing chat: the same page either way.",
      render: () => (
        <SharedChatUnavailable email="bob@example.com" emailVerified />
      ),
    },
    {
      name: "Not available, unverified",
      render: () => (
        <SharedChatUnavailable
          email="bartholomew.fitzgerald@northwind-industries-holdings.example.com"
          emailVerified={false}
        />
      ),
    },
  ],
};
