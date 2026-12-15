// @vitest-environment jsdom
import { act, useRef, useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { useEarlyInput } from "./use-early-input";

function Field({ onValue }: { onValue: (value: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  useEarlyInput(ref, value, setValue);
  onValue(value);
  return (
    <input
      ref={ref}
      aria-label="Search"
      value={value}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

/** Server-render the field, type `early` into it, then hydrate. */
function hydrateAfterTyping(early: string) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<Field onValue={() => undefined} />);
  document.body.append(container);
  const input = container.querySelector("input") as HTMLInputElement;
  input.value = early;
  const seen: string[] = [];
  act(() => {
    root = hydrateRoot(
      container,
      <Field onValue={(value) => seen.push(value)} />,
    );
  });
  return { input, seen };
}

describe("useEarlyInput", () => {
  it("keeps text typed before hydration", () => {
    const { input, seen } = hydrateAfterTyping("gmail");
    expect(seen.at(-1)).toBe("gmail");
    expect(input.value).toBe("gmail");
  });

  it("changes nothing when nothing was typed", () => {
    const { input, seen } = hydrateAfterTyping("");
    expect(seen).toEqual([""]);
    expect(input.value).toBe("");
  });
});
