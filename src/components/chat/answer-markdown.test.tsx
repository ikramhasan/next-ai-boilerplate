import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ui from "@/i18n/messages/en/ui.json";
import { sharedAttachmentUrl } from "@/lib/attachments/url";
import { AnswerMarkdown } from "./answer-markdown";
import { AttachmentSourceProvider } from "./message-parts";

const ID = "01a273dc-8194-74ba-be96-4a3e7ea62e09";
const URL_ = `/api/attachments/${ID}`;

function html(markdown: string, source?: (id: string) => string) {
  const answer = <AnswerMarkdown>{markdown}</AnswerMarkdown>;
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={{ ui }}>
      {source ? (
        <AttachmentSourceProvider source={source}>
          {answer}
        </AttachmentSourceProvider>
      ) : (
        answer
      )}
    </NextIntlClientProvider>,
  );
}

describe("files in an answer", () => {
  it("draws a saved image where it stands, never inside a <p>", () => {
    for (const markdown of [
      `Before:\n\n![Sales](${URL_})\n\nAfter`,
      `Before ![Sales](${URL_}) after`,
    ]) {
      const out = html(markdown);
      expect(out).toContain('alt="Sales"');
      expect(out).toContain(`src="${URL_}"`);
      expect(out).not.toMatch(/<p[^>]*>(?:(?!<\/p>).)*<div/);
    }
  });

  it("shows a placeholder, not half an address, while it streams", () => {
    const out = html(`Here:\n\n![Sales](/api/attachments/01a2`);
    expect(out).toContain('data-streamdown="image-placeholder"');
    expect(out).not.toContain("<img");
  });

  it("shows files on lines of their own as download chips", () => {
    const out = html(`Both:\n\n[Report.pdf](${URL_})\n[Sales.csv](${URL_})`);
    expect(out.match(/data-slot="message-attachment-file"/g)).toHaveLength(2);
    expect(out).toContain('download="Report.pdf"');
    expect(out).toContain(`href="${URL_}"`);
  });

  it("keeps a file in a sentence a link, and other links as they were", () => {
    const out = html(`See [the report](${URL_}) or [docs](https://a.test/x).`);
    expect(out).not.toContain('data-slot="message-attachment-file"');
    expect(out).toMatch(/<a[^>]*download[^>]*>the report<\/a>/);
    expect(out).toContain('href="https://a.test/x"');
  });

  it("loads both from the view's own route when it has one", () => {
    const out = html(
      `![Sales](${URL_})\n\n[Report.pdf](${URL_})`,
      (id) => `/elsewhere/${id}`,
    );
    expect(out).toContain(`src="/elsewhere/${ID}"`);
    expect(out).toContain(`href="/elsewhere/${ID}"`);
    expect(out).not.toContain(URL_);
  });

  it("gives a share's viewer the image, and a file's name only", () => {
    const shared = sharedAttachmentUrl(ID, ID);
    const out = html(
      `![Sales](${shared})\n\n[Report.pdf](${shared})\n\nSee [it](${shared}).`,
    );
    expect(out).toContain(`src="${shared}"`);
    expect(out).toContain('data-slot="message-attachment-file"');
    expect(out).not.toMatch(/<a[^>]*href="\/api/);
  });
});
