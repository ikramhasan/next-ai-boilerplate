/**
 * Whether an `Accept` header asks for Markdown at least as much as for
 * HTML. Only a named `text/markdown` counts: browsers and search engines
 * send wildcards and get HTML, as does `text/markdown;q=0`.
 */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept?.includes("text/markdown")) {
    return false;
  }
  const quality = (type: string): number => {
    for (const part of accept.split(",")) {
      const [name = "", ...params] = part.split(";").map((s) => s.trim());
      if (name.toLowerCase() === type) {
        const q = params.find((param) => /^q=/i.test(param))?.slice(2);
        return q === undefined ? 1 : Number(q) || 0;
      }
    }
    return 0;
  };
  const markdown = quality("text/markdown");
  return markdown > 0 && markdown >= quality("text/html");
}
