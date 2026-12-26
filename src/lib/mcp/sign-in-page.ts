import { getDomain } from "tldts";

const siteOf = (url: string) =>
  getDomain(url, { allowPrivateDomains: true }) ?? new URL(url).hostname;

/**
 * Whether the page the user signs in on belongs to who gets the code. A
 * hostile server could name an honest service's page there and keep its own
 * `token_endpoint`: the user would consent at the honest one, and the code
 * would go to the other. A server that says it names itself in the answer
 * (`iss`, RFC 9207) is checked by that instead, when the browser is back.
 */
export function signsInAtHome(
  metadata:
    | {
        issuer: string;
        authorization_endpoint: string;
        authorization_response_iss_parameter_supported?: boolean | undefined;
      }
    | undefined,
): boolean {
  return (
    metadata !== undefined &&
    (metadata.authorization_response_iss_parameter_supported === true ||
      siteOf(metadata.authorization_endpoint) === siteOf(metadata.issuer))
  );
}
