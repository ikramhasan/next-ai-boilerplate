import { z } from "zod";
import { safeRedirectPath } from "@/lib/auth/redirect";

/*
 * Validation of what the browser sends the connections routes and pages.
 * Pure and client-safe (the route handlers, the callback page and the
 * unit tests share it). Nothing from the request reaches a `Location`
 * header or a link without passing through here.
 */

/** Composio's toolkit slugs: lower-case letters, digits, `_` and `-` (some start with `_`: `_1password`). */
export const toolkitSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  // No message: nobody types a slug; a server action answers a bad one
  // with the generic form error, the routes with a code.
  .regex(/^[a-z0-9_][a-z0-9_-]{0,63}$/);

/** Toolkits one status request may ask about. */
export const MAX_STATUS_TOOLKITS = 10;

/** Where the connect flow ends when the request names no way back. */
export const CONNECTIONS_PATH = "/connections";

const linkRequestSchema = z.object({
  toolkit: toolkitSlugSchema,
  return: z.unknown().optional(),
});

export interface LinkRequest {
  toolkit: string;
  /** A safe same-origin path, or undefined (a chat's new tab). */
  returnTo?: string;
}

/**
 * The body of `POST /api/connections/link` (form fields or JSON), or null.
 * An unsafe `return` is dropped rather than refusing the request.
 */
export function parseLinkRequest(input: unknown): LinkRequest | null {
  const parsed = linkRequestSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  const returnTo = safeReturnPath(parsed.data.return);
  return returnTo
    ? { toolkit: parsed.data.toolkit, returnTo }
    : { toolkit: parsed.data.toolkit };
}

/** A same-origin page path to continue at after connecting, or undefined. */
export function safeReturnPath(value: unknown): string | undefined {
  return safeRedirectPath(value, "") || undefined;
}

/**
 * Whether a connect link from the backend may be sent to the browser:
 * Composio's hosted page over https, or (the mock only) our own stand-in
 * page. Anything else is a backend fault, never followed.
 */
export function isAllowedConnectUrl(
  url: string,
  { mocked }: { mocked: boolean },
): boolean {
  if (mocked) {
    return (
      safeRedirectPath(url, "") === url &&
      url.startsWith("/connections/mock-authorize?")
    );
  }
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "connect.composio.dev" &&
      parsed.port === "" &&
      parsed.username === "" &&
      parsed.password === ""
    );
  } catch {
    return false;
  }
}

/**
 * `?toolkits=a,b,c` of the status route: distinct valid slugs, at most
 * `MAX_STATUS_TOOLKITS`, or null for a missing, empty, oversized or
 * malformed list.
 */
export function parseStatusToolkits(value: string | null): string[] | null {
  if (value === null || value.length > 1000) {
    return null;
  }
  const slugs = value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  if (slugs.length === 0 || slugs.length > MAX_STATUS_TOOLKITS) {
    return null;
  }
  const parsed: string[] = [];
  for (const slug of slugs) {
    const result = toolkitSlugSchema.safeParse(slug);
    if (!result.success) {
      return null;
    }
    if (!parsed.includes(result.data)) {
      parsed.push(result.data);
    }
  }
  return parsed;
}

/**
 * Why a connect form came back to the catalogue instead of the provider:
 * `?notice=<kind>&toolkit=<slug>`. Only these values are ever shown, and
 * the toolkit's name comes from our catalogue, never from the URL.
 */
export const CONNECT_NOTICES = ["not-connectable", "unavailable"] as const;
export type ConnectNotice = (typeof CONNECT_NOTICES)[number];

export function parseConnectNotice(
  notice: unknown,
  toolkit: unknown,
): { notice: ConnectNotice; toolkit: string | null } | null {
  if (
    typeof notice !== "string" ||
    !(CONNECT_NOTICES as readonly string[]).includes(notice)
  ) {
    return null;
  }
  const slug = toolkitSlugSchema.safeParse(toolkit);
  return {
    notice: notice as ConnectNotice,
    toolkit: slug.success ? slug.data : null,
  };
}

/** `/connections?notice=…&toolkit=…`: where a refused connect form lands. */
export function connectNoticePath(
  notice: ConnectNotice,
  toolkit: string,
): string {
  const params = new URLSearchParams({ notice, toolkit });
  return `${CONNECTIONS_PATH}?${params.toString()}`;
}

/** Whether the request asked for a JSON answer instead of a redirect. */
export function wantsJson(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("application/json");
}
