import type { CompatibleLanguageModel } from "@ai-sdk/workflow";
import { type ChatModelSpec, createChatLanguageModel } from "./model";

/**
 * The serialisable chat model for a spec. Lives apart from the class: the
 * Workflow SDK needs custom-serialised classes constructed outside the
 * workflow file that uses them (vercel/workflow#1365).
 */
export function chatModel(spec: ChatModelSpec): CompatibleLanguageModel {
  return createChatLanguageModel(spec);
}
