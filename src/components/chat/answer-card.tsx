import type { ReactNode } from "react";

/*
 * What the user decided, once a foreground tool has its answer: each
 * question (or request) in muted text with the user's answer under it, on a
 * plain bordered card as wide as the chat. Shared by questions (`askUser`)
 * and approvals so both settle into the same shape.
 */

export interface AnswerCardItem {
  key: string;
  question: string;
  answer: string;
  /** The answer is a non-answer ("Skipped", "Declined"): muted. */
  muted?: boolean;
  /** Under the answer, such as a link to manage what it did. */
  extra?: ReactNode;
}

export function AnswerCard({
  items,
  label,
  tool,
}: {
  items: readonly AnswerCardItem[];
  /** The card's accessible name. */
  label: string;
  /** The tool's name, as `data-tool`. */
  tool: string;
}) {
  return (
    <dl
      data-tool={tool}
      data-slot="answer-card"
      aria-label={label}
      className="flex w-full min-w-0 flex-col gap-4 rounded-xl border border-default px-3.5 py-3 text-sm"
    >
      {items.map((item) => (
        <div key={item.key} className="flex min-w-0 flex-col gap-1">
          <dt className="text-pretty wrap-break-word text-muted-foreground">
            {item.question}
          </dt>
          <dd
            className={
              item.muted
                ? "text-muted-foreground/70"
                : "whitespace-pre-wrap text-pretty wrap-break-word text-foreground"
            }
          >
            {item.answer}
          </dd>
          {item.extra ? <dd className="pt-1">{item.extra}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
