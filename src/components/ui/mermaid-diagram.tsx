"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import type { MountOptions } from "pele/lazy";
import * as React from "react";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
} from "@/components/ui/code-block";

// A Mermaid diagram in an answer (```mermaid), drawn by Pele: a Mermaid
// renderer with no dependencies that outputs plain SVG. Pele and the code
// for the diagram's type load on the first diagram, never before. Labels
// are SVG text, never HTML or script; links and images are off, so a
// diagram the model wrote cannot make a request. The colours and fonts are
// the page's tokens (`--pele-*` in `globals.css`), so a theme change needs
// no redraw; Pele lays the diagram out again when its container's width
// changes (a wide flowchart turns vertical on a phone). A diagram that
// still does not fit shrinks to at most `MIN_DIAGRAM_SCALE`, then scrolls
// sideways, so its text stays readable (Pele's own zoom would add controls
// over the copy button and leave the text tiny until used).
//
// `fallback` is shown until the diagram is drawn and whenever Pele cannot
// draw it (an invalid diagram stays readable as its source, with no error
// text: the code says what went wrong better than a parser's message would).

type Pele = typeof import("pele/lazy");

const OPTIONS = {
  links: false,
  images: false,
  zoom: false,
  fontSize: 14,
} satisfies MountOptions;

/** The smallest a diagram is drawn to fit, as a share of its natural size. */
const MIN_DIAGRAM_SCALE = 0.75;

let pelePromise: Promise<Pele> | null = null;

function loadPele(): Promise<Pele> {
  pelePromise ??= import("pele/lazy").catch((error: unknown) => {
    // A failed download (offline, a replaced deploy) is retried next time.
    pelePromise = null;
    throw error;
  });
  return pelePromise;
}

/** Loads Pele and the diagram's type, then checks that the code parses. */
async function prepare(code: string): Promise<Pele> {
  const pele = await loadPele();
  await pele.load(pele.detectType(code));
  pele.parse(code);
  return pele;
}

function MermaidDiagram({
  code,
  fallback,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** The diagram's Mermaid source. */
  code: string;
  /** Shown until the diagram is drawn, and in its place if it can't be. */
  fallback: React.ReactNode;
}) {
  const t = useTranslations("ui.markdown");
  // The last code that parsed, with the renderer that will draw it.
  const [ready, setReady] = React.useState<{
    pele: Pele;
    code: string;
  } | null>(null);
  const boxRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let cancelled = false;
    prepare(code)
      .then((pele) => {
        if (!cancelled) setReady({ pele, code });
      })
      .catch(() => {
        if (!cancelled) setReady(null);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  React.useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || ready === null) {
      return;
    }
    const mounted = ready.pele.mount(box, ready.code, {
      ...OPTIONS,
      onRender: ({ width }) => {
        const svg = box.querySelector("svg");
        if (svg) {
          svg.style.minWidth = `${width * MIN_DIAGRAM_SCALE}px`;
        }
      },
      onError: () => setReady(null),
    });
    return () => {
      mounted.destroy();
      box.replaceChildren();
    };
  }, [ready]);

  if (ready === null) {
    return fallback;
  }

  return (
    <CodeBlock
      data-diagram="mermaid"
      className={cn("markdown__diagram", className)}
      {...props}
    >
      <div
        ref={boxRef}
        // A figure, not an image: the diagram's labels stay readable.
        role="figure"
        aria-label={t("diagram")}
        tabIndex={0}
        className="scroll-fade-x scrollbar-thin overflow-x-auto overscroll-x-contain p-4 outline-none focus-visible:focus-ring *:[svg]:mx-auto *:[svg]:block"
      />
      <CodeBlockActions>
        <CodeBlockCopyButton value={code.replace(/\n$/, "")} />
      </CodeBlockActions>
    </CodeBlock>
  );
}

export { MermaidDiagram };
