import type {
  ChatShareState,
  SharedByMeItem,
  SharedWithMeItem,
  ShareRecipient,
} from "@/lib/sharing/types";
import { FIXTURE_NOW } from "./chat-fixtures";

/*
 * Chat sharing as the share dialog and "Shared with me" receive it, for
 * stories. Fixed dates (formatted in `FIXTURE_ZONE`) so the server render
 * and the hydration agree.
 */

const hoursAgo = (hours: number) =>
  new Date(FIXTURE_NOW - hours * 3_600_000).toISOString();

const recipient = (
  email: string,
  hours: number,
  emailed = true,
): ShareRecipient => ({ email, invitedAt: hoursAgo(hours), emailed });

export const SHARE_URL =
  "http://localhost:3000/share/5f0c1e9a-3b7d-4c2e-9a41-7d2f8e6b1c30";

export const SHARED_RESTRICTED: ChatShareState = {
  shareId: "5f0c1e9a-3b7d-4c2e-9a41-7d2f8e6b1c30",
  url: SHARE_URL,
  isPublic: false,
  snapshotAt: hoursAgo(26),
  outdated: false,
  recipients: [
    recipient("grace.hopper@example.com", 26),
    recipient("alan@example.org", 25),
    recipient("katherine.johnson@nasa.example", 3),
  ],
  removed: false,
};

/** An admin took the link down. */
export const SHARED_REMOVED: ChatShareState = {
  ...SHARED_RESTRICTED,
  removed: true,
};

export const SHARED_PUBLIC: ChatShareState = {
  ...SHARED_RESTRICTED,
  isPublic: true,
  recipients: [],
};

export const SHARED_OUTDATED: ChatShareState = {
  ...SHARED_RESTRICTED,
  outdated: true,
};

export const SHARED_EMAIL_FAILED: ChatShareState = {
  ...SHARED_RESTRICTED,
  recipients: [
    recipient("grace.hopper@example.com", 26),
    recipient("bounced@mail.invalid-domain.example", 0.2, false),
    recipient("alan@example.org", 0.2, false),
  ],
};

/** The longest address the server accepts (254 characters). */
const LONGEST_EMAIL =
  "bartholomew.fitzgerald-wisniewska.kowalczyk.procurement.lead2026@northwind-industries-holdings-emea-subsidiary-operations-group.regional-office-procurement-and-vendor-management-division-uk.accounts-payable-and-receivable-departments-europe-west-1a2b.com";

const NAMES = [
  "aleksandra.wisniewska-kowalczyk",
  "jo",
  "bartholomew.fitzgerald",
  "李小龙",
  "o'connor",
  "team+design-review",
  "a",
  "maría-josé.garcía-hernández",
];

/** Fifty people (the limit), long and short, some not emailed. */
export const SHARED_FULL: ChatShareState = {
  ...SHARED_OUTDATED,
  isPublic: true,
  recipients: [
    recipient(LONGEST_EMAIL, 300),
    ...Array.from({ length: 49 }, (_, index) => {
      const name = NAMES[index % NAMES.length] ?? "someone";
      const local = /^[\x20-\x7e]+$/.test(name) ? name : `user${index}`;
      return recipient(
        `${local}.${index}@northwind-industries-holdings.example.com`,
        200 - index * 3,
        index % 11 !== 4,
      );
    }),
  ],
};

export const SHARED_WITH_ME: SharedWithMeItem[] = [
  {
    shareId: "0b6f6a0e-6b1e-4f43-9d55-1c1f2a3b4c5d",
    title: "Quarterly planning notes",
    sharedByName: "Grace Hopper",
    sharedAt: hoursAgo(2),
    isNew: true,
  },
  {
    shareId: "1c7a7b1f-7c2f-4a54-8e66-2d2a3b4c5d6e",
    title: null,
    sharedByName: "Alan Turing",
    sharedAt: hoursAgo(30),
    isNew: true,
  },
  {
    shareId: "2d8b8c2a-8d3a-4b65-9f77-3e3b4c5d6e7f",
    title: "How do I migrate the billing tables without downtime?",
    sharedByName: "Katherine Johnson",
    sharedAt: hoursAgo(24 * 9),
    isNew: false,
  },
];

export const SHARED_WITH_ME_WORST: SharedWithMeItem[] = [
  {
    shareId: "3e9c9d3b-9e4b-4c76-8a88-4f4c5d6e7f80",
    title:
      "A remarkably long conversation title that keeps going well past the width of the dialog, up to the one hundred and twenty",
    sharedByName:
      "Aleksandra Wiśniewska-Kowalczyk von Hohenzollern-Sigmaringen",
    sharedAt: hoursAgo(1),
    isNew: true,
  },
  {
    shareId: "4fa0ae4c-af5c-4d87-9b99-505d6e7f8091",
    title: "Supercalifragilisticexpialidocious_configuration_file_parser_v2",
    sharedByName: "Jo",
    sharedAt: hoursAgo(5),
    isNew: false,
  },
  {
    shareId: "50b1bf5d-b06d-4e98-8caa-616e7f8091a2",
    title: "東京での会議の議事録をまとめてください 🗂️",
    sharedByName: "李小龙",
    sharedAt: hoursAgo(24 * 400),
    isNew: true,
  },
  {
    shareId: "61c2c06e-c17e-4fa9-9dbb-727f8091a2b3",
    title: null,
    sharedByName: "A",
    sharedAt: hoursAgo(24 * 40),
    isNew: false,
  },
];

const byMe = (
  index: number,
  item: Partial<SharedByMeItem> & Pick<SharedByMeItem, "title">,
): SharedByMeItem => {
  const shareId = `7a1d2c3e-4b5f-4a6b-8c7d-00000000000${index}`;
  return {
    shareId,
    chatId: `01a27465-0000-7000-8000-00000000000${index}`,
    url: `http://localhost:3000/share/${shareId}`,
    isPublic: false,
    people: 0,
    sharedAt: hoursAgo(index * 40 + 1),
    removed: false,
    ...item,
  };
};

export const SHARED_BY_ME: SharedByMeItem[] = [
  byMe(1, { title: "Trip planning", isPublic: true }),
  byMe(2, { title: "Quarterly planning notes", people: 3 }),
  byMe(3, { title: "Launch checklist", isPublic: true, people: 1 }),
  byMe(4, { title: null }),
  byMe(5, { title: "Weekend reading", isPublic: true, removed: true }),
];

export const SHARED_BY_ME_WORST: SharedByMeItem[] = [
  byMe(6, {
    title:
      "A remarkably long conversation title that keeps going well past the width of the page, up to the one hundred and twenty",
    isPublic: true,
    people: 50,
  }),
  byMe(7, {
    title: "Supercalifragilisticexpialidocious_configuration_file_parser_v2",
    removed: true,
  }),
  byMe(8, { title: "東京での会議の議事録をまとめてください 🗂️", people: 50 }),
];
