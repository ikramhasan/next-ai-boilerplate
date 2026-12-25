import type { KeyboardEvent } from "react";

/** What Shift+Enter does, for Return on a touch keyboard. */
function insertNewline(
  field: HTMLTextAreaElement,
  onValueChange: (value: string) => void,
) {
  const { selectionStart, selectionEnd, value } = field;
  const next = `${value.slice(0, selectionStart)}\n${value.slice(selectionEnd)}`;
  onValueChange(next);
  requestAnimationFrame(() => {
    field.selectionStart = selectionStart + 1;
    field.selectionEnd = selectionStart + 1;
  });
}

/** Enter sends; Shift+Enter (and Return on a touch keyboard) adds a line. */
export function onEnter(
  event: KeyboardEvent<HTMLTextAreaElement>,
  {
    dictating,
    onValueChange,
    submit,
  }: {
    dictating: boolean;
    onValueChange: (value: string) => void;
    submit: () => void;
  },
) {
  if (event.key !== "Enter" || event.shiftKey) {
    return;
  }
  // On touch keyboards Return makes a new line; the send button sends.
  if (window.matchMedia("(pointer: coarse)").matches) {
    event.preventDefault();
    if (!dictating) {
      insertNewline(event.currentTarget, onValueChange);
    }
    return;
  }
  // Safari fires the Enter that ends an IME composition after
  // compositionend, as keyCode 229: not a send.
  if (event.nativeEvent.isComposing || event.keyCode === 229) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  submit();
}
