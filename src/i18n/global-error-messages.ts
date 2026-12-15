import type { Locale } from "./config";

/**
 * The root error page's strings. It renders without the translations (the
 * layout that provides them is what failed), so they are bundled with it;
 * `messages.test.ts` keeps them equal to `common.error`.
 */
export const GLOBAL_ERROR_MESSAGES: Record<
  Locale,
  { title: string; retry: string }
> = {
  en: { title: "Something went wrong", retry: "Try again" },
  bn: { title: "কিছু একটা সমস্যা হয়েছে", retry: "আবার চেষ্টা করুন" },
};
