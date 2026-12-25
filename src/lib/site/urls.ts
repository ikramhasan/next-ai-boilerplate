import { env } from "@/env";

/** A path of ours as an absolute URL on the public origin. */
export function siteUrl(path = "/"): string {
  return new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
}
