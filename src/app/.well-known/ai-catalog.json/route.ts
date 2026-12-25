import { aiCatalog } from "@/lib/site/catalog";
import { jsonResponse } from "@/lib/site/responses";

export function GET(): Response {
  return jsonResponse(aiCatalog(), "application/ai-catalog+json");
}
