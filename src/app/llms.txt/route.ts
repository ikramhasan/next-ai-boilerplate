import { llmsTxt } from "@/lib/site/indexes";
import { textResponse } from "@/lib/site/responses";

export function GET(): Response {
  return textResponse(llmsTxt(), "text/plain");
}
