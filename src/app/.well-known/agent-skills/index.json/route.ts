import { skillsIndex } from "@/lib/site/catalog";
import { jsonResponse } from "@/lib/site/responses";

export function GET(): Response {
  return jsonResponse(skillsIndex());
}
