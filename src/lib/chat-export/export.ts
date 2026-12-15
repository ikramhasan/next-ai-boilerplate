import "server-only";
import { cookies } from "next/headers";
import { siteConfig } from "@/config/site";
import { intlLocale, type Locale } from "@/i18n/config";
import { getServerTranslator } from "@/i18n/server";
import { loadChat } from "@/lib/ai/chat/data";
import { MODEL_IDS, MODELS, type ModelId } from "@/lib/ai/models";
import { appOrigin } from "@/lib/auth/route";
import type { SessionUser } from "@/lib/auth/session";
import { chatErrorText } from "@/lib/chat-ui/errors";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { chatToMarkdown } from "./markdown";
import { exportFilename, exportMessages } from "./model";
import { renderExport } from "./render";
import { chatToTypst } from "./typst";

/*
 * One chat as a file (Markdown, PDF, DOCX or HTML), for its owner
 * (`GET /api/chats/<id>/export`). Loads
 * the selected branch with `loadChat` (someone else's chat is null, like a
 * missing one), without usage, and writes it in the viewer's language.
 * Reads only: no read mark, no branch change.
 */

export const EXPORT_FORMATS = {
  markdown: { extension: "md", type: "text/markdown; charset=utf-8" },
  pdf: { extension: "pdf", type: "application/pdf" },
  docx: {
    extension: "docx",
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  html: { extension: "html", type: "text/html; charset=utf-8" },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;

/** Formats compiled by Typst on the server (limited per user). */
export function isRenderedFormat(format: ExportFormat): boolean {
  return format !== "markdown";
}

export function isExportFormat(value: string | null): value is ExportFormat {
  return value !== null && Object.hasOwn(EXPORT_FORMATS, value);
}

export interface ExportFile {
  body: string | Uint8Array<ArrayBuffer>;
  type: string;
  filename: string;
}

async function viewerTimeZone(): Promise<string> {
  const zone = decodeURIComponent(
    (await cookies()).get(TIME_ZONE_COOKIE)?.value ?? "",
  );
  return isTimeZone(zone) ? zone : "UTC";
}

function modelName(id: string): string | null {
  return (MODEL_IDS as readonly string[]).includes(id)
    ? MODELS[id as ModelId].name
    : null;
}

/** The ten digits of `locale`, or null when they are 0-9. */
function digitsOf(locale: Locale): string[] | null {
  const format = new Intl.NumberFormat(intlLocale(locale), {
    useGrouping: false,
  });
  const digits = Array.from({ length: 10 }, (_, digit) => format.format(digit));
  return digits.join("") === "0123456789" ? null : digits;
}

/** The chat as a file, or null when it is not the user's. */
export async function exportChat(
  user: SessionUser,
  chatId: string,
  format: ExportFormat,
  locale: Locale,
): Promise<ExportFile | null> {
  const loaded = await loadChat(user.id, chatId, { showUsage: false });
  if (!loaded) {
    return null;
  }
  const t = getServerTranslator(locale, "chat");
  const messages = exportMessages(loaded.messages, (message) =>
    chatErrorText(t, message.metadata?.error ?? { kind: "generic" }),
  );
  const { extension, type } = EXPORT_FORMATS[format];
  const filename = exportFilename(
    loaded.chat.title,
    t("export.filename"),
    extension,
  );
  if (format === "markdown") {
    const body = chatToMarkdown(
      { title: loaded.chat.title, messages },
      {
        untitled: t("screen.untitled"),
        user: t("export.user"),
        assistant: t("export.assistant"),
        attachments: t("export.attachments"),
        file: t("export.file"),
        question: t("export.question"),
        answer: t("export.answer"),
        skipped: t("export.skipped"),
        sources: t("export.sources"),
        stopped: t("export.stopped"),
      },
    );
    return { body, type, filename };
  }

  const timeZone = await viewerTimeZone();
  const tag = intlLocale(locale);
  const time = new Intl.DateTimeFormat(tag, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  const day = new Intl.DateTimeFormat(tag, { dateStyle: "long", timeZone });
  const source = chatToTypst(
    {
      appName: siteConfig.name,
      appUrl: appOrigin(),
      title: loaded.chat.title,
      userName: user.name,
      meta: [
        user.name,
        t("export.started", { date: day.format(loaded.chat.createdAt) }),
        t("export.messages", { count: messages.length }),
      ],
      exported: t("export.exported", { date: time.format(new Date()) }),
      digits: digitsOf(locale),
      lang: locale,
      messages,
      formatTime: (date) => time.format(date),
      modelName,
    },
    {
      kicker: t("export.conversation"),
      untitled: t("screen.untitled"),
      assistant: t("export.assistant"),
      file: t("export.file"),
      questions: t("export.questions"),
      skipped: t("export.skipped"),
      sources: t("export.sources"),
      stopped: t("export.stopped"),
      // The template fills the numbers in.
      pageLabel: t("export.page", {
        current: "{current}",
        total: "{total}",
      }),
    },
  );
  const title = loaded.chat.title?.trim() || t("screen.untitled");
  return { body: await renderExport(source, format, title), type, filename };
}
