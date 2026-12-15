import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { standaloneHtml } from "@typstream/dom";
import { createEngine, type NodeEngine, render } from "@typstream/node";

/*
 * Compiles an export's Typst (`typst.ts`) to PDF, DOCX or HTML with
 * typstream: Typst 0.15.1 as WebAssembly on worker threads. One engine per
 * process, created on the first export and shared by every user, so the
 * wasm module is compiled and the fonts loaded once and Typst's caches stay
 * warm. The template draws all three (`typst/chat-export.typ`): pages for
 * PDF and DOCX (`sys.inputs.format`), semantic HTML for `target() ==
 * "html"`.
 *
 * A document sees only the files passed here (the template and the logo):
 * no filesystem, no network. A compile that runs too long or grows too
 * large costs its worker, which is replaced, never the server. Everything
 * from the chat reaches it as string literals (`typstString`). Typst's HTML
 * is not sanitized: `standaloneHtml` gives the file a Content-Security-Policy
 * that runs no script, loads nothing and submits nothing.
 */

/** Worker threads compiling at once. Exports are rare and take ~1 s. */
const EXPORT_WORKERS = 2;
/** Watchdog per compile; a long chat compiles well within it. */
const EXPORT_TIMEOUT_MS = 20_000;
/** Replace a worker whose wasm memory grew past this (it never shrinks). */
const EXPORT_MAX_MEMORY_BYTES = 512 * 1024 * 1024;
/** Exports queued or compiling in this process before new ones are turned away. */
const MAX_PENDING_EXPORTS = 6;

export type RenderedFormat = "pdf" | "docx" | "html";

/**
 * The template, its logo and its fonts (OFL, licences beside them), read
 * from one folder relative to the app's root. The standalone build copies
 * it beside the server (`outputFileTracingIncludes` in next.config.ts).
 */
function asset(name: string): string {
  return path.join(process.cwd(), "src/lib/chat-export/typst", name);
}

const FONT_FILES = [
  "Geist-Regular.ttf",
  "Geist-Italic.ttf",
  "Geist-Medium.ttf",
  "Geist-SemiBold.ttf",
  "Geist-SemiBoldItalic.ttf",
  "Geist-Bold.ttf",
  "Geist-BoldItalic.ttf",
  "GeistMono-Regular.ttf",
  "NotoSansBengali-Regular.ttf",
  "NotoSansBengali-Medium.ttf",
  "NotoSansBengali-SemiBold.ttf",
  "NotoSansBengali-Bold.ttf",
] as const;

// Dev hot reloads re-evaluate this module. Keeping the engine on
// `globalThis` stops each reload from starting new workers and leaking the
// old ones (as `src/db/client.ts` does for its pool). In production the
// module is evaluated once anyway.
const globalForExport = globalThis as typeof globalThis & {
  __chatExportEngine?: Promise<NodeEngine>;
};

/** The process's engine, with the fonts loaded once. */
function sharedEngine(): Promise<NodeEngine> {
  if (!globalForExport.__chatExportEngine) {
    const created = Promise.all(
      FONT_FILES.map((file) => readFile(asset(`fonts/${file}`))),
    ).then((fonts) =>
      createEngine({
        workers: EXPORT_WORKERS,
        timeoutMs: EXPORT_TIMEOUT_MS,
        maxMemoryBytes: EXPORT_MAX_MEMORY_BYTES,
        // Typst's own set (math, DejaVu) and the script fonts (Arabic,
        // Devanagari) stay as fallbacks for text Geist and Noto Sans
        // Bengali lack.
        fonts: fonts.map((bytes) => new Uint8Array(bytes)),
      }),
    );
    created.catch(() => {
      // Let the next export try again (a file missing from a deploy, say).
      globalForExport.__chatExportEngine = undefined;
    });
    globalForExport.__chatExportEngine = created;
  }
  return globalForExport.__chatExportEngine;
}

/** The files a document may read: a few kilobytes, read per export. */
async function templateFiles(): Promise<{
  files: Record<string, string | Uint8Array>;
  stylesheet: string;
}> {
  const [template, logo, css] = await Promise.all([
    readFile(asset("chat-export.typ"), "utf8"),
    readFile(asset("logo.svg")),
    readFile(asset("chat-export.css"), "utf8"),
  ]);
  const logoUrl = `data:image/svg+xml;base64,${logo.toString("base64")}`;
  return {
    files: { "chat-export.typ": template, "logo.svg": new Uint8Array(logo) },
    stylesheet: `:root { --chat-export-logo: url("${logoUrl}"); }\n${css}`,
  };
}

/** Too many exports are being made in this process right now. */
export class ExportBusyError extends Error {
  constructor() {
    super("Too many exports in progress");
    this.name = "ExportBusyError";
  }
}

let pending = 0;

/**
 * A document from `chatToTypst` as a file: PDF or DOCX bytes, or a
 * standalone HTML document. Throws when it fails.
 */
export async function renderExport(
  source: string,
  format: RenderedFormat,
  title: string,
): Promise<Uint8Array<ArrayBuffer> | string> {
  if (pending >= MAX_PENDING_EXPORTS) {
    throw new ExportBusyError();
  }
  pending += 1;
  try {
    const [engine, { files, stylesheet }] = await Promise.all([
      sharedEngine(),
      templateFiles(),
    ]);
    const options = { engine, files, inputs: { format } };
    const result =
      format === "docx"
        ? // Only the glyphs used (and Latin-1): a fraction of whole fonts.
          await render(source, "docx", { ...options, fonts: "subset" })
        : await render(source, format, options);
    if (!result.ok) {
      const errors = result.diagnostics
        .filter((diagnostic) => diagnostic.severity === "error")
        .slice(0, 5)
        .map((diagnostic) => `${diagnostic.code ?? ""} ${diagnostic.message}`);
      throw new Error(`${format} export did not compile: ${errors.join("; ")}`);
    }
    if (typeof result.data === "string") {
      return standaloneHtml(result.data, {
        theme: "light",
        stylesheets: [stylesheet],
        title,
      });
    }
    // Its own buffer: a response body can't be a view of shared memory.
    return new Uint8Array(result.data);
  } finally {
    pending -= 1;
  }
}
