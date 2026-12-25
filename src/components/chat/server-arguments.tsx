"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { everyArgument } from "./tool-arguments";
import { useToolWords } from "./tool-presentation";

/*
 * What a call to one of the user's own servers sends, in its request: all
 * of it. A long one starts folded and says so.
 */

const LINES = 8;
const LONG = 300;

export function ServerArguments({ value }: { value: unknown }) {
  const words = useToolWords();
  const [all, setAll] = useState(false);
  const lines = everyArgument(value, words);
  if (lines.length === 0) {
    return null;
  }
  const isLong = (text: string) =>
    text.length > LONG || text.split("\n").length > 4;
  const folded =
    !all && (lines.length > LINES || lines.some((line) => isLong(line.value)));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <dl
        data-slot="server-arguments"
        className="grid min-w-0 grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-0.5"
      >
        {(folded ? lines.slice(0, LINES) : lines).map((line) => (
          <div key={line.key} className="contents">
            <dt className="max-w-44 [overflow-wrap:anywhere] text-muted-foreground">
              {line.label}
            </dt>
            <dd
              className={cn(
                "min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground",
                folded && isLong(line.value) && "line-clamp-4",
              )}
              data-replay={line.secret ? "hide" : undefined}
            >
              {line.value}
            </dd>
          </div>
        ))}
      </dl>
      {folded ? (
        <Button
          size="sm"
          variant="ghost"
          className="-ms-3 self-start text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {words.t("showEverything")}
        </Button>
      ) : null}
    </div>
  );
}
