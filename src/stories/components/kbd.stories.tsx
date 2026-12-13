import type { ComponentProps } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Kbd } from "@/components/ui/kbd";

const KEYS = {
  command: ["⌘", "Command"],
  shift: ["⇧", "Shift"],
  ctrl: ["⌃", "Control"],
  option: ["⌥", "Option"],
  enter: ["↵", "Enter"],
  escape: ["⎋", "Escape"],
  tab: ["⇥", "Tab"],
  space: ["␣", "Space"],
  up: ["↑", "Up"],
  down: ["↓", "Down"],
  left: ["←", "Left"],
  right: ["→", "Right"],
  pageup: ["⇞", "Page up"],
  pagedown: ["⇟", "Page down"],
  home: ["↖", "Home"],
  end: ["↘", "End"],
} as const;

type KeyName = keyof typeof KEYS;

/** A key combination: named keys render as glyphs with an accessible title. */
function Keys({
  keys,
  children,
  variant,
}: {
  keys: KeyName[];
  children?: string;
  variant?: ComponentProps<typeof Kbd>["variant"];
}) {
  return (
    <Kbd variant={variant}>
      {keys.map((key) => (
        <abbr key={key} title={KEYS[key][1]}>
          {KEYS[key][0]}
        </abbr>
      ))}
      {children && <span>{children}</span>}
    </Kbd>
  );
}

const SHORTCUTS = [
  ["Copy", ["command"], "C"],
  ["Paste", ["command"], "V"],
  ["Cut", ["command"], "X"],
  ["Undo", ["command"], "Z"],
  ["Redo", ["command", "shift"], "Z"],
] as const;

export const stories: StoryFile = {
  description: "Displays a keyboard key or shortcut.",
  stories: [
    {
      name: "Usage",
      render: () => (
        <>
          <Keys keys={["command"]}>K</Keys>
          <Keys keys={["shift"]}>P</Keys>
          <Keys keys={["ctrl"]}>C</Keys>
          <Keys keys={["option"]}>D</Keys>
        </>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex flex-col gap-4">
          {SHORTCUTS.map(([label, keys, key]) => (
            <div key={label} className="flex items-center gap-2">
              <span>{label}:</span>
              <Keys keys={[...keys]}>{key}</Keys>
              <Keys keys={[...keys]} variant="light">
                {key}
              </Keys>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Navigation keys",
      render: () => (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Arrow Keys:</span>
            <div className="flex items-center gap-2">
              <Keys keys={["up"]} />
              <Keys keys={["down"]} />
              <Keys keys={["left"]} />
              <Keys keys={["right"]} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">
              Page Navigation:
            </span>
            <div className="flex items-center gap-2">
              <Keys keys={["pageup"]} />
              <Keys keys={["pagedown"]} />
              <Keys keys={["home"]} />
              <Keys keys={["end"]} />
            </div>
          </div>
        </div>
      ),
    },
    {
      name: "Inline usage",
      render: () => (
        <div className="space-y-4">
          <p className="text-sm">
            Press <Kbd>Esc</Kbd> to close the dialog.
          </p>
          <p className="text-sm">
            Use <Keys keys={["command"]}>K</Keys> to open the command palette.
          </p>
          <p className="text-sm">
            Navigate with <Keys keys={["up"]} /> and <Keys keys={["down"]} />{" "}
            arrow keys.
          </p>
          <p className="text-sm">
            Save your work with <Keys keys={["command"]}>S</Keys> regularly.
          </p>
        </div>
      ),
    },
    {
      name: "Instructional text",
      render: () => (
        <div className="rounded-lg bg-surface p-4">
          <h4 className="mb-2 text-sm font-semibold">Quick Actions</h4>
          <ul className="space-y-2 text-sm">
            <li>
              • Open search: <Keys keys={["command"]}>K</Keys>
            </li>
            <li>
              • Toggle sidebar: <Keys keys={["command"]}>B</Keys>
            </li>
            <li>
              • New file: <Keys keys={["command"]}>N</Keys>
            </li>
            <li>
              • Quick save: <Keys keys={["command"]}>S</Keys>
            </li>
          </ul>
        </div>
      ),
    },
    {
      name: "Special keys",
      render: () => (
        <div className="space-y-3">
          <p className="text-sm">
            Press <Keys keys={["enter"]} /> to confirm or{" "}
            <Keys keys={["escape"]} /> to cancel.
          </p>
          <p className="text-sm">
            Use <Keys keys={["tab"]} /> to navigate between form fields and{" "}
            <Keys keys={["shift", "tab"]} /> to go back.
          </p>
          <p className="text-sm">
            Hold <Keys keys={["space"]} /> to temporarily enable panning mode.
          </p>
        </div>
      ),
    },
  ],
};
