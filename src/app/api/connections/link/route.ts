import { trackFeature } from "@/lib/analytics/server";
import { appOrigin, withUser } from "@/lib/auth/route";
import {
  connectionsEnabled,
  connectionsMocked,
} from "@/lib/connections/config";
import {
  ConnectionsUpstreamError,
  ToolkitNotConnectableError,
} from "@/lib/connections/errors";
import { createConnectLink } from "@/lib/connections/links";
import {
  CONNECTIONS_PATH,
  connectNoticePath,
  isAllowedConnectUrl,
  type LinkRequest,
  parseLinkRequest,
  wantsJson,
} from "@/lib/connections/requests";
import { log } from "@/lib/log";

/*
 * Start connecting an app: `POST { toolkit, return? }`, form-encoded (the
 * catalogue's Connect button, no JavaScript needed) or JSON (the chat's
 * Connect card).
 *
 * - A form gets a 303 to the provider's hosted sign-in page (the mock: our
 *   `/connections/mock-authorize`); when the app cannot be connected, or
 *   the provider is down, a 303 back to the catalogue with a notice.
 * - `Accept: application/json` gets `{ url }` (200) to open in a new tab,
 *   or `{ error }` with 400 (bad body), 404 (connections off), 409 (the app
 *   cannot be connected), 503 (the provider failed).
 *
 * `withUser`: anonymous → 401, a cross-origin POST → 403. The link is
 * minted per click for the session's user (links expire in ten minutes)
 * and only Composio's own host is ever put in `Location`.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function seeOther(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: new URL(location, appOrigin()).href, ...NO_STORE },
  });
}

async function readBody(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      return await request.json();
    }
    if (
      type.includes("application/x-www-form-urlencoded") ||
      type.includes("multipart/form-data")
    ) {
      return Object.fromEntries(
        [...(await request.formData()).entries()].filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      );
    }
  } catch {
    // Unreadable body: answered below as a bad request.
  }
  return null;
}

type Outcome =
  | { url: string }
  | { refused: "not-connectable"; reason: ToolkitNotConnectableError["reason"] }
  | { refused: "unavailable" };

async function mintLink(userId: string, link: LinkRequest): Promise<Outcome> {
  try {
    const { redirectUrl } = await createConnectLink(userId, link.toolkit, {
      ...(link.returnTo ? { returnTo: link.returnTo } : {}),
    });
    if (!isAllowedConnectUrl(redirectUrl, { mocked: connectionsMocked() })) {
      log.error("[connections] refused a connect link on an unexpected host");
      return { refused: "unavailable" };
    }
    trackFeature(userId, "connection");
    return { url: redirectUrl };
  } catch (error) {
    if (error instanceof ToolkitNotConnectableError) {
      return { refused: "not-connectable", reason: error.reason };
    }
    // The provider failed (`ConnectionsUpstreamError`) or anything else
    // went wrong: logged, and the user gets the calm "try again" outcome
    // instead of an error page in place of the catalogue.
    log.error(
      error instanceof ConnectionsUpstreamError
        ? "[connections] the provider refused a connect link"
        : "[connections] connect link failed",
      error,
    );
    return { refused: "unavailable" };
  }
}

function answerJson(outcome: Outcome): Response {
  if ("url" in outcome) {
    return json({ url: outcome.url });
  }
  return outcome.refused === "not-connectable"
    ? json({ error: "not_connectable", reason: outcome.reason }, 409)
    : json({ error: "unavailable" }, 503);
}

function answerForm(outcome: Outcome, toolkit: string): Response {
  return "url" in outcome
    ? seeOther(outcome.url)
    : seeOther(connectNoticePath(outcome.refused, toolkit));
}

export const POST = withUser(async (request, { user }) => {
  const asJson = wantsJson(request);
  if (!connectionsEnabled()) {
    return json({ error: "not_found" }, 404);
  }
  const link = parseLinkRequest(await readBody(request));
  if (!link) {
    return asJson
      ? json({ error: "invalid_request" }, 400)
      : seeOther(CONNECTIONS_PATH);
  }
  const outcome = await mintLink(user.id, link);
  return asJson ? answerJson(outcome) : answerForm(outcome, link.toolkit);
});
