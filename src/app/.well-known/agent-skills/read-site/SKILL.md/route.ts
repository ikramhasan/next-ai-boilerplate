import { siteSkill } from "@/lib/site/catalog";
import { textResponse } from "@/lib/site/responses";

export function GET(): Response {
  return textResponse(siteSkill(), "text/markdown");
}
