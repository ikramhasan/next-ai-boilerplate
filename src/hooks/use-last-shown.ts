"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

/**
 * When a component the chat area may keep hidden (`<Activity>`,
 * `kept-screens.ts`) was last shown: mounted, or shown again (`Date.now()`
 * time; 0 before its first layout). Something that happened before that
 * moment happened while it was out of view, or before it existed: an answer
 * that ended then must not be announced as if it ended just now.
 *
 * A hidden component's state updates are applied only once it shows again,
 * so an effect sees such a change after the show, as if it were new; this
 * tells the two apart. Layout effects run on every show, before any effect.
 */
export function useLastShown(): RefObject<number> {
  const shown = useRef(0);
  useLayoutEffect(() => {
    shown.current = Date.now();
  }, []);
  return shown;
}
