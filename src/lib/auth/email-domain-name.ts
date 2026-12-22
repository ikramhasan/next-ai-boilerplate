/* Email domain names, as admins type them and as rules match them. Pure. */

const DOMAIN =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

/** `@Example.com` → `example.com`; null when it is not a domain. */
export function normalizeEmailDomain(input: string): string | null {
  const domain = input.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN.test(domain) ? domain : null;
}

/** `a.b.co` → `a.b.co`, `b.co`: never a bare ending like `co`. */
export function domainAndParents(domain: string): string[] {
  const labels = domain.trim().toLowerCase().replace(/\.$/, "").split(".");
  return labels.slice(0, -1).map((_, index) => labels.slice(index).join("."));
}
