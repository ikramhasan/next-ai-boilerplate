import { type RefObject, useEffectEvent, useLayoutEffect } from "react";

/*
 * Text typed into a server-rendered field before the page hydrated lives
 * only in the DOM: React never saw a change event, and the field's next
 * render replaces it with the state's value. Called in a controlled field,
 * this takes that text over once, on mount, so an early typist's words are
 * kept (and whatever reacts to them, a search, runs).
 */
export function useEarlyInput(
  ref: RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  value: string,
  setValue: (text: string) => void,
) {
  const adopt = useEffectEvent(
    (element: HTMLInputElement | HTMLTextAreaElement) => {
      if (element.value !== "" && element.value !== value) {
        setValue(element.value);
      }
    },
  );
  useLayoutEffect(() => {
    if (ref.current) {
      adopt(ref.current);
    }
  }, [ref]);
}
