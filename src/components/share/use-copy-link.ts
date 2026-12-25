"use client";

import { useEffect, useState } from "react";

/** Copy a share's link: `copied` for a moment, `failed` until it works. */
export function useCopyLink(url: string, initialFailed = false) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(initialFailed);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      if (!navigator.clipboard) {
        throw new Error("No clipboard");
      }
      await navigator.clipboard.writeText(url);
      setFailed(false);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }
  return { copied, failed, copy };
}
